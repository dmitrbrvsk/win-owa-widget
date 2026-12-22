import { app, BrowserWindow } from 'electron';

import { registerAccountIpc } from './accountIpc';
import { openExternal, uiLang } from './appActions';
import { runtime } from './appRuntime';
import { createAppUpdates, createWindowsInstaller } from './appUpdates';
import { appWindows, windowAccounts } from './appWindows';
import { broadcast } from './broadcast';
import {
    calendarContext,
    calendarEvents,
    calendarFor,
    calendarRevision,
    eventTarget,
} from './calendarContext';
import { registerCalendarIpc } from './calendarIpc';
import { registerCreateIpc } from './createIpc';
import { registerDataIpc } from './dataIpc';
import { registerEditIpc } from './editIpc';
import { registerEditorIpc } from './editorIpc';
import { checkFocusAvailability } from './focusAvailability';
import { handle } from './ipcHandlers';
import { registerMail } from './mailIpc';
import { askNative, confirmChange } from './meetingDialogs';
import { MeetingGate } from './meetingGate';
import { registerNotesIpc } from './notesIpc';
import { registerCalendarPlanning } from './planningIpc';
import { showPopup } from './popupWindow';
import { registerPreferenceIpc } from './preferenceIpc';
import { registerScheduleIpc } from './scheduleIpc';
import { registerSettingsIpc } from './settingsIpc';
import { registerUpdateIpc } from './updateIpc';
import { registerWindowIpc } from './windowIpc';

export function registerIpc() {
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
        bind: (sender) => {
            if (runtime.accounts?.primaryId)
                windowAccounts.set(sender, { id: runtime.accounts.primaryId });
        },
        label: (id) =>
            id && runtime.accounts
                ? runtime.accounts.profile(id).label
                : runtime.service.settings.account.serverUrl,
        confirm: askNative,
        handle,
    });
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
    registerEditorIpc();
    registerCreateIpc(meetingGate);
    registerEditIpc(meetingGate);
    registerScheduleIpc();
    registerWindowIpc();
}
