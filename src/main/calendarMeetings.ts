import { dedupeEmails, isEmail, normalizeEmail } from '../shared/email';
import { applyResponse, isEffectivelyCancelled } from '../shared/events';
import {
    type CalendarEvent,
    type CreateMeetingInput,
    type EditMeetingInput,
    type EventAttendee,
    type EventDetails,
    type MeetingBefore,
    type ReplyOptions,
    type RsvpAction,
} from '../shared/types';

import { type MeetingField } from './owa/ewsMeeting';
import { OwaError } from './owa/http';
import { type CalendarRuntime } from './calendarRuntime';
import { demoDetails } from './demo';
import {
    applyDemoEdit,
    demoDetailsAfterCreate,
    demoDetailsAfterEdit,
    demoMeetingFromInput,
} from './demoMeetings';

export const STALE_MEETING_MESSAGE =
    'Встреча изменилась. Обновите календарь и откройте встречу заново';

function stopRemoval(error: unknown) {
    return (
        error instanceof OwaError &&
        (error.kind !== 'server' || error.status === 429 || error.status === 503)
    );
}

export class CalendarMeetings {
    constructor(private readonly runtime: CalendarRuntime) {}
    async details(id: string): Promise<EventDetails> {
        const e = this.runtime.find(id);
        if (this.runtime.demo) return this.runtime.demoCreatedDetails.get(e.id) ?? demoDetails(e);
        return this.runtime.request(
            (client) => client.fetchDetails(e.id, e.changeKey),
            this.runtime.requestGate,
        );
    }

    async attendeesForSearch(id: string): Promise<EventAttendee[]> {
        if (this.runtime.demo) return (await this.details(id)).attendees;
        const event = this.runtime.find(id);
        return this.runtime.attendeeSearch.load(event, (gate) =>
            this.runtime.request((client) => client.fetchDetails(id, event.changeKey), gate),
        );
    }

    /** Look up the current invitation locally. Only Exchange can identify the organizer. */
    replyTarget(id: string): CalendarEvent {
        const e = this.runtime.find(id);
        if (e.isOrganizer) throw new Error('Это ваша встреча: на неё нельзя ответить организатору');
        if (!e.changeKey) throw new Error('На это приглашение нельзя ответить');
        if (isEffectivelyCancelled(e)) throw new Error('Встреча отменена');
        return e;
    }

    /** A silent reply cannot contain a comment addressed to the organizer. */
    async respond(
        id: string,
        action: RsvpAction,
        message?: string,
        options?: ReplyOptions,
    ): Promise<void> {
        const e = this.replyTarget(id);
        if (options?.series && !e.isRecurring) throw new Error('Это не серия встреч');
        if (options && !options.notify && message)
            throw new Error('Без уведомления нельзя отправить комментарий');
        if (!this.runtime.demo) {
            await this.runtime.request(
                (client) =>
                    options
                        ? client.respond(e.id, e.changeKey, action, message, options)
                        : client.respond(e.id, e.changeKey, action, message),
                this.runtime.requestGate,
            );
        }
        // Optimistic update; the next sync brings the server's truth (and a new ChangeKey).
        this.runtime.events = applyResponse(
            this.runtime.events,
            e,
            action,
            options?.series,
            (event) => {
                this.runtime.answersDuringSync.set(event.id, event.responseType);
            },
        );
        this.runtime.emit('changed');
        if (!this.runtime.demo) {
            const { generation } = this.runtime;
            setTimeout(() => {
                void this.refreshAfterChange(generation);
            }, 1500);
        }
    }

    async deleteCancelled(events: CalendarEvent[], check: () => void) {
        const { generation } = this.runtime;
        const removed = new Set<string>();
        for (const event of events) {
            const verify = () => {
                check();
                this.runtime.assertGeneration(generation);
                const current = this.runtime.find(event.id);
                if (
                    !event.changeKey ||
                    !current.isCancelled ||
                    current.changeKey !== event.changeKey
                )
                    throw new Error(STALE_MEETING_MESSAGE);
            };
            try {
                verify();
                if (!this.runtime.demo) {
                    // eslint-disable-next-line no-await-in-loop -- Verify each version and remove serially; never replay the batch.
                    await this.runtime.request((client) =>
                        client.deleteCancelled(event.id, event.changeKey!, verify),
                    );
                }
                removed.add(event.id);
                this.runtime.removedDuringSync.add(event.id);
            } catch (error) {
                this.runtime.assertGeneration(generation);
                if (this.runtime.settings.privacyMode || stopRemoval(error)) break;
            }
        }
        this.runtime.events = this.runtime.events.filter((e) => !removed.has(e.id));
        this.runtime.emit('changed');
        if (!this.runtime.demo) void this.refreshAfterChange(generation);
        return { removed: removed.size, failed: events.length - removed.size };
    }

    /** MeetingGate validates and confirms before delivery. Demo invitations stay local. */
    async createMeeting(m: CreateMeetingInput): Promise<void> {
        if (this.runtime.demo) {
            this.addDemoMeeting(m);
            return;
        }
        if (!this.runtime.client)
            throw new Error('Аккаунт не настроен: укажите сервер в настройках');
        // After a wrong password the login is not tried again by itself (it could lock the domain account).
        if (this.runtime.authLatched)
            throw new Error('Вход в Exchange не удался. Проверьте логин и пароль в настройках');
        const { generation } = this.runtime;
        try {
            await this.runtime.request((client) => client.createMeeting(m));
        } catch (e) {
            this.runtime.assertGeneration(generation);
            // The answer was lost: the meeting may exist, so the calendar is refreshed to show what is really there.
            if (e instanceof OwaError && e.kind === 'network')
                void this.refreshAfterChange(generation);
            throw e;
        }
        void this.refreshAfterChange(generation);
    }

    /** Read the original meeting from the synced list and Exchange, never from the window. */
    async meetingBefore(
        id: string,
        verifyEdit = false,
        strictVersion = false,
    ): Promise<MeetingBefore> {
        const { generation } = this.runtime;
        const e = this.runtime.find(id);
        if (!e.isOrganizer)
            throw new Error('Менять и отменять можно только встречи, которые вы организуете');
        if (isEffectivelyCancelled(e)) throw new Error('Эта встреча уже отменена');
        const details = await this.details(id);
        this.runtime.assertGeneration(generation);
        let occurrence = verifyEdit && e.isRecurring === true;
        if (verifyEdit && !this.runtime.demo) {
            const item = await this.runtime.request(
                (client) => client.verifyCalendarItem(e.id),
                this.runtime.requestGate,
            );
            // Attaching a fresh key to stale occurrence fields would defeat NeverOverwrite.
            if (
                (strictVersion && item.changeKey !== e.changeKey) ||
                (item.occurrence ? item.changeKey !== e.changeKey : occurrence)
            )
                throw new Error(STALE_MEETING_MESSAGE);
            occurrence = item.occurrence;
        }
        this.runtime.assertGeneration(generation);
        // Exchange may list the organizer among the attendees; nobody invites themselves.
        const guests = details.attendees.filter((a) => a.response !== 'organizer');
        const of = (kind: 'required' | 'optional') =>
            guests
                .filter((a) => a.kind === kind && isEmail(a.email ?? ''))
                .map((a) => normalizeEmail(a.email!));
        const withoutEmail = guests.filter((a) => !isEmail(a.email ?? '')).map((a) => a.kind);
        return {
            id: e.id,
            changeKey: e.changeKey,
            occurrence,
            isAllDay: e.isAllDay,
            showAs: e.showAs,
            isPrivate: e.isPrivate,
            title: e.title,
            start: e.start,
            end: e.end,
            location: e.location ?? '',
            body: details.bodyText ?? '',
            requiredAttendees: dedupeEmails(of('required')),
            optionalAttendees: dedupeEmails(of('optional')),
            ...(withoutEmail.length ? { withoutEmail } : {}),
        };
    }

    /** Sends a change the caller has already validated and the person has already confirmed. */
    async updateMeeting(
        before: MeetingBefore,
        after: EditMeetingInput,
        fields: readonly MeetingField[],
    ): Promise<void> {
        if (this.runtime.demo) {
            const updated = applyDemoEdit(this.runtime.events, this.runtime.demoCreated, after);
            this.runtime.events = updated.events;
            this.runtime.demoCreated = updated.created;
            const details = this.runtime.demoCreatedDetails;
            details.set(
                before.id,
                demoDetailsAfterEdit(
                    after,
                    fields.includes('body') ? undefined : details.get(before.id),
                ),
            );
            this.runtime.emit('changed');
            return;
        }

        this.runtime.find(before.id);
        if (!this.runtime.client)
            throw new Error('Аккаунт не настроен: укажите сервер в настройках');
        if (this.runtime.authLatched)
            throw new Error('Вход в Exchange не удался. Проверьте логин и пароль в настройках');
        const { generation } = this.runtime;
        try {
            await this.runtime.request((client) => client.updateMeeting(before, after, fields));
        } catch (e) {
            this.runtime.assertGeneration(generation);
            if (e instanceof OwaError && e.kind === 'network')
                void this.refreshAfterChange(generation);
            throw e;
        }
        void this.refreshAfterChange(generation);
    }

    /** Calls a meeting off; everyone invited is told by the server. Already validated and confirmed. */
    async cancelMeeting(before: MeetingBefore): Promise<void> {
        if (this.runtime.demo) {
            this.runtime.events = this.runtime.events.filter((e) => e.id !== before.id);
            this.runtime.demoCreated = this.runtime.demoCreated.filter((e) => e.id !== before.id);
            this.runtime.emit('changed');
            return;
        }

        this.runtime.find(before.id);
        if (!this.runtime.client)
            throw new Error('Аккаунт не настроен: укажите сервер в настройках');
        if (this.runtime.authLatched)
            throw new Error('Вход в Exchange не удался. Проверьте логин и пароль в настройках');
        const { generation } = this.runtime;
        try {
            await this.runtime.request((client) =>
                client.cancelMeeting(before.id, before.changeKey),
            );
        } catch (e) {
            this.runtime.assertGeneration(generation);
            if (e instanceof OwaError && e.kind === 'network')
                void this.refreshAfterChange(generation);
            throw e;
        }
        void this.refreshAfterChange(generation);
    }

    /** A sync that is already running started before the change; wait for it, then load again. */
    private async refreshAfterChange(generation: number) {
        await this.runtime.inFlight?.catch(() => {});
        if (generation !== this.runtime.generation) return;
        await this.runtime.syncNow('manual');
    }

    private addDemoMeeting(m: CreateMeetingInput) {
        const id = `demo-new-${this.runtime.demoCreated.length + 1}`;
        const event = demoMeetingFromInput(m, id);
        if (this.runtime.demoCreated.length >= 50) this.runtime.demoCreated.shift();
        this.runtime.demoCreated.push(event);
        this.runtime.demoCreatedDetails.set(id, demoDetailsAfterCreate(m));
        this.runtime.events = [...this.runtime.events, event].toSorted((a, b) =>
            a.start.localeCompare(b.start),
        );
        this.runtime.emit('changed');
    }
}
