import { BrowserWindow } from 'electron';

import { alternatives } from '../shared/alternatives';
import { IPC } from '../shared/types';

import { OwaError } from './owa/errors';
import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { calendarContext, calendarEvents, calendarRevision, eventTarget } from './calendar-context';
import { STALE_MEETING_MESSAGE } from './calendar-service';
import { handle } from './ipc-handlers';
import { describeError, log } from './log';
import { confirmInvitations } from './meeting-dialogs';
import { type MeetingGate } from './meeting-gate';

export function registerCreateIpc(meetingGate: MeetingGate) {
    handle(IPC.createMeeting, async (e, input, source) => {
        try {
            const { calendar, check, id } = calendarContext(e.sender, source);
            const result = await meetingGate.submit(input, {
                confirm: (meeting) => {
                    check();
                    return confirmInvitations(meeting, id);
                },
                deliver: async (meeting) => {
                    check();
                    await calendar.createMeeting(meeting);
                    try {
                        check();
                        calendar.local.rememberMeeting(meeting, calendar.events);
                    } catch (error) {
                        log.warn(`recent: not saved: ${describeError(error)}`);
                    }
                },
            });
            log.info(
                `createMeeting: ${result.status}${result.status === 'created' ? `, ${result.invited} invited` : ''}`,
            );
            return result;
        } catch (cause) {
            // Counts and kinds only: what failed may quote what the person typed (an address), which is never logged.
            log.warn(
                `createMeeting: failed (${cause instanceof OwaError ? `${cause.kind}${cause.status ? `, HTTP ${cause.status}` : ''}` : 'refused'})`,
            );
            throw cause;
        }
    });
    handle(IPC.alternativeTimes, async (e, raw) => {
        const win = BrowserWindow.fromWebContents(e.sender);
        if (!win || (win !== appWindows.popup && win !== appWindows.calendarWin))
            throw new Error('Другое время доступно только в окнах календаря');
        const rev = calendarRevision();
        const valid = () =>
            !runtime.service.settings.privacyMode &&
            rev === calendarRevision() &&
            calendarEvents().find((item) => item.id === raw);
        const event = valid();
        if (!event) throw new Error(STALE_MEETING_MESSAGE);
        const { id, calendar } = eventTarget(raw);
        const details = await calendar.details(id);
        if (!valid()) throw new Error(STALE_MEETING_MESSAGE);
        const result = await alternatives({
            event,
            attendees: details.attendees,
            events: calendarEvents(),
            now: new Date(),
            from: runtime.service.settings.workdayStartHour,
            until: runtime.service.settings.workdayEndHour,
            load: (request) =>
                runtime.accounts
                    ? runtime.accounts.availability(calendar, request)
                    : calendar.availability(request),
        });
        const latest = valid();
        if (!latest || latest.changeKey !== event.changeKey) throw new Error(STALE_MEETING_MESSAGE);
        return result;
    });
}
