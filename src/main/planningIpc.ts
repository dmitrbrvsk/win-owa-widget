import { type IpcMainInvokeEvent, type MessageBoxOptions, type WebContents } from 'electron';

import { conflictsInRange } from '../shared/conflicts';
import { formatWhen } from '../shared/meetingConfirm';
import { safeUrl } from '../shared/meetingUrl';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type CalendarEvent,
    type EditMeetingInput,
    IPC,
    type MeetingBefore,
} from '../shared/types';
import { parseAvailabilityRequest, parseEditMeeting, parseId } from '../shared/validate';

import { changedFields } from './owa/ewsMeeting';
import { type CalendarService, STALE_MEETING_MESSAGE } from './calendarService';
import { reserveFocusPlan } from './focusPlan';
import { type MeetingExtrasStore } from './meetingExtrasStore';
import { type MeetingGate, SlidingWindow } from './meetingGate';

interface PlanningDeps {
    handle: <A extends unknown[]>(
        channel: string,
        fn: (event: IpcMainInvokeEvent, ...args: A) => unknown,
    ) => void;
    gate: MeetingGate;
    privacy: () => boolean;
    contextFor: (
        sender: WebContents,
        source?: unknown,
    ) => { calendar: CalendarService; check: () => void; id?: string };
    targetFor: (id: unknown) => { calendar: CalendarService; id: string };
    revisionOf: () => number;
    events: () => CalendarEvent[];
    calendarFor: (sender: WebContents) => CalendarService;
    availability: (
        calendar: CalendarService,
        request: AvailabilityRequest,
    ) => Promise<AvailabilityResult>;
    accountLabel: (id?: string) => string | undefined;
    askNative: (options: MessageBoxOptions) => Promise<number>;
    confirmChange: (
        before: MeetingBefore,
        after: EditMeetingInput,
        fields: readonly string[],
        warning?: string,
    ) => Promise<boolean>;
    openExternal: (url: string) => Promise<void>;
    extras: MeetingExtrasStore;
    lang: () => 'ru' | 'en';
}

export function registerCalendarPlanning({
    handle,
    gate,
    privacy,
    contextFor,
    targetFor,
    revisionOf,
    events,
    calendarFor,
    availability,
    accountLabel,
    askNative,
    confirmChange,
    openExternal,
    extras,
    lang,
}: PlanningDeps) {
    const linkPrompts = new SlidingWindow(12, 600_000);
    handle(IPC.reserveFocusPlan, async (e, input, source) => {
        const context = contextFor(e.sender, source);
        const revision = revisionOf();
        const check = () => {
            context.check();
            if (privacy() || revision !== revisionOf())
                throw new Error('Аккаунты изменились: пересчитайте план');
        };
        return reserveFocusPlan(gate, input, {
            check,
            available: async (plan) => {
                check();
                const request = parseAvailabilityRequest({
                    emails: [],
                    start: plan[0].start,
                    end: plan.at(-1)!.end,
                });
                const result = await availability(context.calendar, request);
                check();
                if (!result.self) throw new Error('Не удалось проверить вашу занятость');
                const unit = result.slotMinutes * 60_000;
                const base = Date.parse(result.start);
                for (const block of plan) {
                    const from = Math.floor((Date.parse(block.start) - base) / unit);
                    const to = Math.ceil((Date.parse(block.end) - base) / unit);
                    if (
                        Date.parse(block.start) <= Date.now() ||
                        from < 0 ||
                        to > result.self.digits.length ||
                        !/^0+$/.test(result.self.digits.slice(from, to))
                    )
                        throw new Error('Время занято или занятость неизвестна: пересчитайте план');
                }
            },
            confirm: async (plan) => {
                check();
                const ru = lang() === 'ru';
                const account = accountLabel(context.id);
                return (
                    (await askNative({
                        type: 'question',
                        title: 'OWA Widget',
                        message: ru
                            ? `Создать блоки Focus Time (${plan.length})?`
                            : `Create Focus Time blocks (${plan.length})?`,
                        detail: [
                            account ?? '',
                            ...plan.map((meeting) =>
                                formatWhen(meeting.start, meeting.end, lang()),
                            ),
                            '',
                            ru
                                ? 'Личные занятые события без приглашений. При сбое создание остановится; уже созданные события сохранятся.'
                                : 'Private busy appointments, no invitations. Creation stops on failure; completed appointments remain.',
                        ].join('\n'),
                        buttons: ru ? ['Отмена', 'Создать'] : ['Cancel', 'Create'],
                        defaultId: 0,
                        cancelId: 0,
                        noLink: true,
                    })) === 1
                );
            },
            create: (meeting) => context.calendar.createMeeting(meeting),
        });
    });
    handle(IPC.rescheduleMeeting, async (_e, raw) => {
        if (!raw || typeof raw !== 'object') throw new Error('Недопустимый перенос');
        const value = raw as Record<string, unknown>;
        const publicId = parseId(value.id);
        const target = targetFor(publicId);
        const revision = target.calendar.accountRevision;
        const check = () => {
            const current = targetFor(publicId);
            if (
                privacy() ||
                current.calendar !== target.calendar ||
                current.id !== target.id ||
                revision !== target.calendar.accountRevision
            )
                throw new Error(STALE_MEETING_MESSAGE);
        };
        return gate.run(async () => {
            check();
            const before = await target.calendar.meetingBefore(target.id, true, true);
            check();
            if (
                typeof value.expectedChangeKey !== 'string' ||
                value.expectedChangeKey !== before.changeKey ||
                before.isAllDay
            )
                throw new Error(STALE_MEETING_MESSAGE);
            const after = parseEditMeeting({
                ...before,
                start: value.start,
                end: value.end,
                recurrence: { kind: 'none' },
            });
            const fields = changedFields(before, after);
            if (!fields.length) throw new Error('Время встречи не изменилось');
            const conflicts = conflictsInRange(
                new Date(after.start),
                new Date(after.end),
                events(),
                publicId,
            );
            const account = events().find((event) => event.id === publicId)?.accountLabel;
            const conflictWarning = conflicts.length
                ? `${lang() === 'ru' ? 'Пересечения с другими встречами' : 'Conflicts with other meetings'}: ${conflicts.length}`
                : '';
            const warning = [account ?? '', conflictWarning].filter(Boolean).join('\n');
            return {
                recipients: before.requiredAttendees.length + before.optionalAttendees.length,
                confirm: () => {
                    check();
                    return confirmChange(before, after, fields, warning);
                },
                deliver: async () => {
                    check();
                    await target.calendar.updateMeeting(
                        { ...before, occurrence: true },
                        after,
                        fields,
                    );
                    return {
                        status: 'updated',
                        invited: before.requiredAttendees.length + before.optionalAttendees.length,
                    };
                },
            };
        });
    });
    handle(IPC.openPreparationLink, async (e, account, id, url) => {
        if (privacy() || account !== calendarFor(e.sender).participantGroupState().account)
            throw new Error('Account changed or privacy mode is enabled');
        const target = targetFor(id);
        const revision = target.calendar.accountRevision;
        const safe = typeof url === 'string' ? safeUrl(url) : null;
        if (
            !safe ||
            !safe.startsWith('https://') ||
            !extras
                .get(target.calendar.participantGroupState().account, target.id)
                .links?.some((link) => link.url === safe)
        )
            throw new Error('Ссылка не сохранена');
        if (!linkPrompts.allows(Date.now())) throw new Error('Слишком часто: подождите');
        linkPrompts.take(Date.now());
        const ru = lang() === 'ru';
        const answer = await askNative({
            type: 'question',
            title: 'OWA Widget',
            message: ru ? 'Открыть ссылку подготовки?' : 'Open preparation link?',
            detail: safe,
            buttons: ru ? ['Отмена', 'Открыть'] : ['Cancel', 'Open'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        });
        if (answer !== 1) return;
        if (
            privacy() ||
            revision !== target.calendar.accountRevision ||
            account !== calendarFor(e.sender).participantGroupState().account
        )
            throw new Error('Account changed or privacy mode is enabled');
        if (
            !extras
                .get(target.calendar.participantGroupState().account, target.id)
                .links?.some((link) => link.url === safe)
        )
            throw new Error('Ссылка больше не сохранена');
        await openExternal(safe);
    });
}
