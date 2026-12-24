import { app, BrowserWindow } from 'electron';

import { registerAccountIpc } from './accountIpc';
import { openExternal, uiLang } from './appActions';
import { runtime } from './appRuntime';
import { createAppUpdates, createWindowsInstaller } from './appUpdates';
import { appWindows } from './appWindows';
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
import { askNative, confirmChange } from './meetingDialogs';
import { MeetingGate } from './meetingGate';
import { registerNotesIpc } from './notesIpc';
import { registerOutbox } from './outboxIpc';
import { registerCalendarPlanning } from './planningIpc';
import { showPopup } from './popupWindow';
import { registerPreferenceIpc } from './preferenceIpc';
import { registerScheduleIpc } from './scheduleIpc';
import { registerSettingsIpc } from './settingsIpc';
import { registerUpdateIpc } from './updateIpc';
import { createNews, registerNewsIpc } from './whatsNew';
import { registerWindowIpc } from './windowIpc';

/** Returns the gate of all calendar writes: MCP goes through the same one as the windows. */
export function registerIpc(firstRun: boolean): MeetingGate {
    runtime.news = createNews(
        app.getVersion(),
        firstRun,
        runtime.service.demo || !app.isPackaged,
        broadcast,
    );
    registerNewsIpc(handle, runtime.news, (sender) => {
        if (sender === appWindows.settingsWin?.webContents) return 'settings';
        return sender === appWindows.popup?.webContents ? 'popup' : undefined;
    });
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
