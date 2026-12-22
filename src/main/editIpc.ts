import { checkedTime } from '../shared/alternatives';
import { replyBody } from '../shared/replyText';
import { type EditMeetingInput, IPC, type MeetingBefore } from '../shared/types';
import { assertBodyLength, parseEditMeeting, parseMeetingReply } from '../shared/validate';

import { OwaError } from './owa/errors';
import { changedFields, type MeetingField } from './owa/ewsMeeting';
import { uiLang } from './appActions';
import { runtime } from './appRuntime';
import { calendarContext, calendarEvents, eventTarget } from './calendarContext';
import { STALE_MEETING_MESSAGE } from './calendarService';
import { handle } from './ipcHandlers';
import { log } from './log';
import { confirmCancellation, confirmChange, confirmReply } from './meetingDialogs';
import { type MeetingGate } from './meetingGate';
import { openCreateMeeting } from './widgetWindows';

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
    handle(IPC.replyToMeeting, async (_e, raw) => {
        try {
            const result = await meetingGate.run(async () => {
                const reply = parseMeetingReply(raw);
                const { calendar, id } = eventTarget(reply.eventId);
                const revision = calendar.accountRevision;
                const event = calendar.replyTarget(id);
                return {
                    recipients: 1,
                    confirm: () => confirmReply(event, reply),
                    deliver: async () => {
                        if (calendar.accountRevision !== revision)
                            throw new Error('Аккаунт изменился');
                        await calendar.respond(id, reply.action, replyBody(event, reply, uiLang()));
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
    handle(IPC.cancelMeeting, async (_e, id) => {
        try {
            const result = await meetingGate.run(async () => {
                const target = eventTarget(id);
                const revision = target.calendar.accountRevision;
                const before = await target.calendar.meetingBefore(target.id);
                const count = before.requiredAttendees.length + before.optionalAttendees.length;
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
