import { BrowserWindow } from 'electron';

import { parseCalendarSelection } from '../shared/calendar';
import { IPC } from '../shared/types';
import { parseAvailabilityRequest, parseStatsRequest } from '../shared/validate';

import { uiLang } from './app-actions';
import { DEMO } from './app-environment';
import { runtime } from './app-runtime';
import { appWindows, windowAccounts } from './app-windows';
import { calendarContext, calendarEvents, calendarRevision, extrasOwner } from './calendar-context';
import { conferenceCommand } from './conference-settings';
import { exportStats } from './export-stats';
import { handle } from './ipc-handlers';
import { askNative } from './meeting-dialogs';
import { watchCommand } from './scheduling';
import { openAvailability, openCalendar, openCreateMeeting, openStats } from './widget-windows';

export function registerScheduleIpc() {
    handle(IPC.conference, (e, action: Parameters<typeof conferenceCommand>[1], source) => {
        if (appWindows.createWin?.webContents !== e.sender)
            throw new Error('Open the meeting editor');
        const { id, calendar, check } = calendarContext(e.sender, source);
        if (id && runtime.accounts && !runtime.accounts.finishConferenceCleanup(id))
            throw new Error('Не удалось очистить настройки конференции. Повторите позже');
        return conferenceCommand(
            {
                id,
                demo: DEMO,
                owner: extrasOwner(calendar),
                ru: uiLang() === 'ru',
                ask: (options) => askNative(options, appWindows.createWin),
                check: () => {
                    check();
                    if (
                        appWindows.createWin?.webContents !== e.sender ||
                        runtime.service.settings.privacyMode
                    )
                        throw new Error('Unavailable');
                },
            },
            action,
        );
    });
    handle(IPC.watchSlots, async (e, action: Parameters<typeof watchCommand>[1], source) => {
        if (appWindows.availabilityWin?.webContents !== e.sender)
            throw new Error('Open availability');
        const { id, calendar, check } = calendarContext(e.sender, source);
        const revision = calendarRevision();
        const valid = () =>
            !runtime.quitting &&
            !runtime.service.settings.privacyMode &&
            revision === calendarRevision();
        const rows = await watchCommand(
            {
                id,
                valid,
                ru: uiLang() === 'ru',
                allowed: () =>
                    runtime.service.settings.notifyChanges &&
                    runtime.extras.preferences(extrasOwner(calendar)).profile === 'work',
                load: (req) =>
                    runtime.accounts
                        ? runtime.accounts.availability(calendar, req)
                        : calendar.availability(req),
                draft: (input) => openCreateMeeting(input, id),
                show: () => openAvailability(),
            },
            action,
        );
        check();
        return rows;
    });
    handle(IPC.openAvailability, () => openAvailability());
    handle(IPC.openCalendar, (_e, raw) => {
        const selection = parseCalendarSelection(raw);
        if (selection.eventId && calendarEvents().every((event) => event.id !== selection.eventId))
            throw new Error('Встреча не найдена: обновите календарь');
        openCalendar(selection);
    });
    handle(IPC.getCalendarSelection, () => appWindows.pendingCalendarSelection);
    handle(IPC.getFindTime, (e) => {
        const { availabilityWin, pendingFindTime } = appWindows;
        if (availabilityWin?.webContents !== e.sender || !pendingFindTime) return null;
        const { accountId, request } = pendingFindTime;
        return accountId === windowAccounts.get(e.sender)?.id ? request : null;
    });
    // Validated here, whatever the page sent: at most 20 plain addresses, a window of at most 14 days.
    handle(IPC.getAvailability, async (e, raw, source) => {
        if (runtime.service.settings.privacyMode)
            throw new Error('Availability unavailable in privacy mode');
        const request = parseAvailabilityRequest(raw);
        const { calendar, check } = calendarContext(e.sender, source);
        const revision = calendarRevision();
        const popup = appWindows.popup?.webContents === e.sender ? appWindows.popup : undefined;
        const guard = () => {
            check();
            if (runtime.service.settings.privacyMode || revision !== calendarRevision())
                throw new Error('Аккаунты изменились: повторите поиск');
            if (popup && (popup.isDestroyed() || !popup.isVisible()))
                throw new Error('Popup hidden');
        };
        // Favorite colleagues use the selected mailbox only. Scheduling also needs our
        // combined availability from the other calendars.
        const result = await (runtime.accounts && !popup
            ? runtime.accounts.availability(calendar, request, guard)
            : calendar.availability(request, guard));
        guard();
        return result;
    });
    handle(IPC.openStats, () => openStats());
    // Validated here, whatever the page sent: a period of at most 60 days, not far from today.
    handle(IPC.getTeamStats, async (e, request, source) => {
        const { calendar, check } = calendarContext(e.sender, source);
        const guard = () => {
            check();
            if (e.sender.isDestroyed() || runtime.service.settings.privacyMode)
                throw new Error('Statistics unavailable');
        };
        guard();
        const result = await calendar.teamHours(parseStatsRequest(request), guard);
        guard();
        return result;
    });
    handle(IPC.getStatsEvents, async (e, request, source) => {
        if (runtime.service.settings.privacyMode)
            throw new Error('Statistics unavailable in privacy mode');
        const { calendar, check } = calendarContext(e.sender, source);
        const result = await calendar.statsEvents(parseStatsRequest(request));
        check();
        if (runtime.service.settings.privacyMode)
            throw new Error('Account or privacy mode changed');
        return result;
    });
    handle(IPC.exportMeetingStats, (e, days) => {
        if (!appWindows.statsWin || BrowserWindow.fromWebContents(e.sender) !== appWindows.statsWin)
            throw new Error('Open the statistics window to export');
        const { check } = calendarContext(e.sender);
        return exportStats(days, appWindows.statsWin, () => {
            try {
                check();
                return !runtime.service.settings.privacyMode;
            } catch {
                return false;
            }
        });
    });
}
