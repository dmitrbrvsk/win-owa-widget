import { BrowserWindow, shell } from 'electron';

import { type AppSettings, IPC } from '../shared/types';
import { parseCreatePrefill, parsePeopleQuery } from '../shared/validate';

import { runtime } from './app-runtime';
import { appWindows, forgetDrafts, windowAccounts } from './app-windows';
import { calendarContext, calendarFor } from './calendar-context';
import { handle } from './ipc-handlers';
import { logPath } from './log';
import { SlidingWindow } from './meeting-gate';
import { openCreateMeeting, openSettings, openWelcome } from './widget-windows';

// A page that asks the directory more than this is not someone typing.
const peopleLookups = new SlidingWindow(60, 60_000);

export function registerEditorIpc() {
    handle(IPC.openLog, () => shell.showItemInFolder(logPath()));
    handle(IPC.openSettings, () => openSettings());
    handle(IPC.openWelcome, () => openWelcome(false));
    (runtime.accounts ?? runtime.service).on(
        'settings',
        (_prev: AppSettings, next: AppSettings) => {
            if (next.privacyMode) forgetDrafts();
        },
    );
    handle(IPC.openCreateMeeting, (e, prefill) => {
        if (runtime.service.settings.privacyMode) return;
        const fromAvailability = appWindows.availabilityWin?.webContents === e.sender;
        if (fromAvailability) calendarFor(e.sender);
        openCreateMeeting(
            prefill === undefined || prefill === null ? undefined : parseCreatePrefill(prefill),
            (fromAvailability ? windowAccounts.get(e.sender)?.id : undefined) ??
                runtime.accounts?.primaryId,
        );
    });
    handle(IPC.getCreatePrefill, (e) =>
        !runtime.service.settings.privacyMode &&
        appWindows.createWin &&
        BrowserWindow.fromWebContents(e.sender) === appWindows.createWin
            ? appWindows.pendingPrefill
            : null,
    );
    handle(IPC.resolvePeople, async (e, query, source) => {
        const popup = appWindows.popup?.webContents === e.sender ? appWindows.popup : undefined;
        const blocked = () =>
            runtime.service.settings.privacyMode ||
            (popup && (popup.isDestroyed() || !popup.isVisible()));
        if (blocked()) return [];
        const q = parsePeopleQuery(query);
        if (!q || !peopleLookups.allows(Date.now())) return [];
        peopleLookups.take(Date.now());
        const { calendar, check } = calendarContext(e.sender, source);
        const people = await calendar.resolvePeople(q);
        check();
        return blocked() ? [] : calendar.local.recent.keepNames(people);
    });
    // Only the settings page records combinations, so only it may let them go for a moment.
    handle(IPC.pauseHotkeys, (e, paused) => {
        if (BrowserWindow.fromWebContents(e.sender) === appWindows.settingsWin)
            runtime.hotkeys.pause(paused === true);
    });
    // Local only: the people and places remembered for this account and the calendar already loaded.
    handle(IPC.getFrequent, (e) => {
        const calendar = calendarFor(e.sender);
        return calendar.settings.privacyMode
            ? { people: [], places: [] }
            : calendar.local.recent.frequent(calendar.events);
    });
    handle(IPC.forgetFrequent, (e) => calendarFor(e.sender).local.recent.forget());
}
