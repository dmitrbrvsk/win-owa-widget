import { app, BrowserWindow } from 'electron';

import { findTimeRequest } from '../shared/find-time';

import { registerAccountIpc } from './account-ipc';
import { openExternal, uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { createAppUpdates, createWindowsInstaller } from './app-updates';
import { appWindows, windowAccounts } from './app-windows';
import { broadcast } from './broadcast';
import {
    calendarContext,
    calendarEvents,
    calendarFor,
    calendarRevision,
    eventTarget,
} from './calendar-context';
import { registerCalendarIpc } from './calendar-ipc';
import { registerColleagueIpc } from './colleague-ipc';
import { registerCreateIpc } from './create-ipc';
import { registerDataIpc } from './data-ipc';
import { registerEditIpc } from './edit-ipc';
import { registerEditorIpc } from './editor-ipc';
import { checkFocusAvailability } from './focus-availability';
import { handle } from './ipc-handlers';
import { registerMail } from './mail-ipc';
import { askNative, confirmChange } from './meeting-dialogs';
import { MeetingGate } from './meeting-gate';
import { registerNotesIpc } from './notes-ipc';
import { registerOutbox } from './outbox-ipc';
import { registerCalendarPlanning } from './planning-ipc';
import { showPopup } from './popup-window';
import { registerPreferenceIpc } from './preference-ipc';
import { registerScheduleIpc } from './schedule-ipc';
import { registerSettingsIpc } from './settings-ipc';
import { registerUpdateIpc } from './update-ipc';
import { registerVacationIpc } from './vacation-ipc';
import { openAvailability } from './widget-windows';
import { registerWindowIpc } from './window-ipc';

/** Returns the gate of all calendar writes: MCP goes through the same one as the windows. */
export function registerIpc(): MeetingGate {
    const installer =
        runtime.updateDemo?.installer(broadcast) ??
        createWindowsInstaller(process.platform, app.isPackaged, process.execPath, broadcast);
    runtime.appUpdates = createAppUpdates({
        demo: runtime.service.demo,
        demoVersion: runtime.updateDemo?.version,
        currentVersion: app.getVersion(),
        language: uiLang,
        changed: broadcast,
        openFailed: showPopup,
        installer,
    });
    appWindows.mail = registerMail({
        settings: () => runtime.service.settings,
        context: calendarContext,
        bind: (sender, accountId) => {
            const id = accountId ?? runtime.accounts?.primaryId;
            if (runtime.accounts && id && runtime.accounts.has(id))
                windowAccounts.set(sender, { id });
        },
        label: (id) =>
            id && runtime.accounts
                ? runtime.accounts.profile(id).label
                : runtime.service.settings.account.serverUrl,
        confirm: askNative,
        popup: () => appWindows.popup,
        watch: () => runtime.mailWatch,
        openExternal,
        findTime: async (sender, mail) => {
            const { calendar, check, id } = calendarContext(sender);
            const own = await calendar.ownAddress();
            check();
            openAvailability(findTimeRequest(mail, own), id);
        },
        handle,
    });
    registerVacationIpc();
    registerColleagueIpc();
    registerAccountIpc();
    registerDataIpc();
    registerUpdateIpc({
        handle,
        updates: runtime.appUpdates,
        parent: (sender) => BrowserWindow.fromWebContents(sender) ?? undefined,
        askNative: runtime.updateDemo?.confirm ?? askNative,
    });
    registerPreferenceIpc({
        handle,
        settings: () => appWindows.settingsWin,
        welcome: () => appWindows.welcomeWin,
        service: runtime.service,
        updates: runtime.appUpdates.notifications,
        askNative,
        language: uiLang,
    });
    // All calendar writes share the same native confirmation and rate limits.
    const meetingGate = new MeetingGate();
    registerCalendarPlanning({
        handle,
        gate: meetingGate,
        privacy: () => runtime.service.settings.privacyMode,
        contextFor: calendarContext,
        targetFor: eventTarget,
        revisionOf: calendarRevision,
        events: calendarEvents,
        calendarFor,
        checkAvailability: (calendar, plan) =>
            checkFocusAvailability(runtime.accounts, calendar, plan),
        accountLabel: (id) => runtime.accounts?.summaries().find((entry) => entry.id === id)?.label,
        askNative,
        confirmChange,
        openExternal,
        extras: runtime.extras,
        lang: uiLang,
    });

    registerCalendarIpc();
    registerSettingsIpc();
    registerNotesIpc();
    registerOutbox();
    registerEditorIpc();
    registerCreateIpc(meetingGate);
    registerEditIpc(meetingGate);
    registerScheduleIpc();
    registerWindowIpc();
    return meetingGate;
}
