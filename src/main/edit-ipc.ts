import { BrowserWindow } from 'electron';

import { editableAgenda } from '../shared/agenda';
import { checkedTime } from '../shared/alternatives';
import { cancellationRecipients } from '../shared/meeting-confirm';
import { replyBody } from '../shared/reply-text';
import { oneLine } from '../shared/text';
import { type EditMeetingInput, IPC, type MeetingBefore } from '../shared/types';
import { assertBodyLength, parseEditMeeting, parseMeetingReply } from '../shared/validate';

import { OwaError } from './owa/errors';
import { changedFields, type MeetingField } from './owa/ews-meeting';
import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { calendarContext, calendarEvents, eventTarget } from './calendar-context';
import { STALE_MEETING_MESSAGE } from './calendar-service';
import { handle } from './ipc-handlers';
import { log } from './log';
import { askNative, confirmCancellation, confirmChange, confirmReply } from './meeting-dialogs';
import { type MeetingGate } from './meeting-gate';
import { openCreateMeeting } from './widget-windows';

/** Exchange replaces a whole attendee list: one with people we cannot address must not be resent. */
function assertEditable(
    before: MeetingBefore,
    after: EditMeetingInput,
    fields: readonly MeetingField[],
) {
    if (fields.includes('body')) assertBodyLength(after.body);
    if (before.withoutEmail?.some((kind) => fields.includes(`${kind}Attendees`)))
        throw new Error(
            'У части участников нет адреса почты: при изменении списка они потеряли бы приглашение. Измените участников в Outlook или OWA',
        );
}

export function registerEditIpc(meetingGate: MeetingGate) {
    handle(IPC.openEditMeeting, async (_e, id, slot) => {
        if (runtime.service.settings.privacyMode) return;
        const target = eventTarget(id);
        const before = await target.calendar.meetingBefore(target.id, true);
        if (runtime.service.settings.privacyMode) return;
        const event = calendarEvents().find((item) => item.id === id);
        if (!event) throw new Error(STALE_MEETING_MESSAGE);
        openCreateMeeting(
            {
                editId: event.id,
                editRecurring: before.occurrence === true,
                editChangeKey: before.occurrence ? before.changeKey : undefined,
                isAllDay: before.isAllDay,
                showAs: before.showAs,
                isPrivate: before.isPrivate,
                title: before.title,
                start: before.start,
                end: before.end,
                ...(slot === undefined ? {} : checkedTime(slot)),
                location: before.location,
                body: before.body,
                agenda: editableAgenda(before.agenda),
                attendees: before.requiredAttendees,
                optional: before.optionalAttendees,
            },
            event.accountId,
        );
    });
    handle(IPC.editMeeting, async (e, input, expectedChangeKey) => {
        try {
            // Everything a change needs is worked out inside the gate: what the meeting is now, what differs,
            // and who would be told — so a window cannot describe a change that was never made.
            const result = await meetingGate.run(async () => {
                const after = parseEditMeeting(input, new Date());
                const { calendar, id } = eventTarget(after.id);
                const context = calendarContext(e.sender);
                if (calendar !== context.calendar) throw new Error('Аккаунт встречи изменился');
                const before = await calendar.meetingBefore(id, true);
                after.id = id;
                if (
                    (before.occurrence || expectedChangeKey !== undefined) &&
                    (!before.occurrence ||
                        typeof expectedChangeKey !== 'string' ||
                        expectedChangeKey !== before.changeKey)
                )
                    throw new Error(STALE_MEETING_MESSAGE);
                const fields = changedFields(before, after);
                if (!fields.length) throw new Error('Во встрече ничего не изменилось');
                assertEditable(before, after, fields);
                // Everyone who is invited now, plus anyone being removed: the server tells them all.
                const told = new Set(
                    [
                        ...before.requiredAttendees,
                        ...before.optionalAttendees,
                        ...after.requiredAttendees,
                        ...after.optionalAttendees,
                    ].map((a) => a.toLowerCase()),
                );
                const invited = after.requiredAttendees.length + after.optionalAttendees.length;
                return {
                    recipients: told.size,
                    confirm: () => confirmChange(before, after, fields),
                    deliver: async () => {
                        context.check();
                        await calendar.updateMeeting(before, after, fields);
                        return { status: 'updated', invited };
                    },
                };
            });
            log.info(`editMeeting: ${result.status}`);
            return result;
        } catch (cause) {
            log.warn(
                `editMeeting: failed (${cause instanceof OwaError ? `${cause.kind}${cause.status ? `, HTTP ${cause.status}` : ''}` : 'refused'})`,
            );
            throw cause;
        }
    });
    // An answer with words: the same gate as every other mail to other people (one at a time, limits,
    // a native confirmation of the exact text), with the organizer as the one recipient.
    handle(IPC.replyToMeeting, async (ipc, raw) => {
        try {
            const result = await meetingGate.run(async () => {
                const reply = parseMeetingReply(raw);
                const { calendar, id } = eventTarget(reply.eventId);
                const revision = calendar.accountRevision;
                const currentTarget = () => {
                    const target = calendar.replyTarget(id);
                    if (
                        reply.expectedChangeKey !== undefined &&
                        (target.changeKey !== reply.expectedChangeKey ||
                            target.responseType === 'declined' ||
                            Date.parse(target.end) <= Date.now() ||
                            runtime.service.settings.privacyMode)
                    )
                        throw new Error(STALE_MEETING_MESSAGE);
                    return target;
                };
                const event = currentTarget();
                return {
                    recipients: 1,
                    confirm: () =>
                        confirmReply(
                            event,
                            reply,
                            BrowserWindow.fromWebContents(ipc.sender) ?? undefined,
                        ),
                    deliver: async () => {
                        if (calendar.accountRevision !== revision)
                            throw new Error('Аккаунт изменился');
                        const target = eventTarget(reply.eventId);
                        if (
                            target.calendar !== calendar ||
                            target.id !== id ||
                            currentTarget().changeKey !== event.changeKey
                        )
                            throw new Error(STALE_MEETING_MESSAGE);
                        const text = replyBody(event, reply, uiLang());
                        if (reply.series)
                            await calendar.respond(id, reply.action, text, {
                                series: true,
                                notify: true,
                            });
                        else await calendar.respond(id, reply.action, text);
                        return { status: 'replied', invited: 1 };
                    },
                };
            });
            log.info(`replyToMeeting: ${result.status}`);
            return result;
        } catch (e) {
            log.warn(
                `replyToMeeting: failed (${e instanceof OwaError ? `${e.kind}${e.status ? `, HTTP ${e.status}` : ''}` : 'refused'})`,
            );
            throw e;
        }
    });
    handle(IPC.deleteCancelled, async (ipc, raw, all) => {
        const { calendar, id } = eventTarget(raw);
        const revision = calendar.accountRevision;
        const selected = calendarEvents().find((event) => event.id === raw);
        // The selected event can disappear from the index after a successful move.
        // Anchor the approved batch to its account. Each remaining item has its own version check.
        const current = () =>
            selected?.accountId ? runtime.accounts?.calendar(selected.accountId) : runtime.service;
        const check = () => {
            if (
                typeof all !== 'boolean' ||
                runtime.service.settings.privacyMode ||
                calendar.accountRevision !== revision ||
                current() !== calendar
            )
                throw new Error(STALE_MEETING_MESSAGE);
        };
        check();
        const targets = calendar.events.filter(
            (e) => e.isCancelled && !!e.changeKey && (all || e.id === id),
        );
        if (targets.every((e) => e.id !== id)) throw new Error(STALE_MEETING_MESSAGE);
        const ru = uiLang() === 'ru';
        const question = ru ? 'Удалить отмененную встречу?' : 'Remove cancelled meeting?';
        const questionAll = ru
            ? 'Удалить все загруженные отмененные встречи этого аккаунта?'
            : 'Remove all loaded cancelled meetings in this account?';
        const label = selected?.accountLabel;
        const answer = await askNative(
            {
                type: 'warning',
                buttons: ru ? ['Отмена', 'Удалить'] : ['Cancel', 'Remove'],
                defaultId: 0,
                cancelId: 0,
                noLink: true,
                message: all ? questionAll : question,
                detail: [
                    label,
                    (ru ? 'Встреч — ' : 'Meetings — ') + targets.length,
                    ...targets.slice(0, 8).map((e) => oneLine(e.title, 100)),
                    targets.length > 8 ? '…' : '',
                    ru
                        ? 'Встречи переместятся в «Удаленные». Никто не получит письмо.'
                        : 'Moves to Deleted Items. Nobody will receive an email.',
                ]
                    .filter(Boolean)
                    .join('\n'),
            },
            BrowserWindow.fromWebContents(ipc.sender) ?? undefined,
        );
        if (answer !== 1) return null;
        check();
        return calendar.deleteCancelled(targets, check);
    });
    handle(IPC.cancelMeeting, async (_e, id) => {
        try {
            const result = await meetingGate.run(async () => {
                const target = eventTarget(id);
                const revision = target.calendar.accountRevision;
                const before = await target.calendar.meetingBefore(target.id);
                const count = cancellationRecipients(before);
                return {
                    recipients: count,
                    confirm: () => confirmCancellation(before, count),
                    deliver: async () => {
                        if (target.calendar.accountRevision !== revision)
                            throw new Error('Аккаунт изменился');
                        await target.calendar.cancelMeeting(before);
                        return { status: 'cancelledMeeting', invited: count };
                    },
                };
            });
            log.info(`cancelMeeting: ${result.status}`);
            return result;
        } catch (e) {
            log.warn(
                `cancelMeeting: failed (${e instanceof OwaError ? `${e.kind}${e.status ? `, HTTP ${e.status}` : ''}` : 'refused'})`,
            );
            throw e;
        }
    });
}
