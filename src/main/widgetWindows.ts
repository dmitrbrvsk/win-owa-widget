import { type CalendarSelection, type CreateMeetingPrefill, IPC } from '../shared/types';

import { DEMO } from './appEnvironment';
import { runtime } from './appRuntime';
import { snapshot } from './appSnapshot';
import { appWindows, windowAccounts } from './appWindows';
import { hidePopup, showPopup } from './popupWindow';
import {
    createAvailability,
    createCalendarWindow,
    createMeetingWindow,
    createSettings,
    createStats,
    createWelcome,
} from './windows';

export function openCalendar(selection?: CalendarSelection) {
    hidePopup();
    if (appWindows.calendarWin && !appWindows.calendarWin.isDestroyed()) {
        if (selection) {
            appWindows.pendingCalendarSelection = selection;
            appWindows.calendarWin.webContents.send(IPC.calendarSelection, selection);
        }
        if (appWindows.calendarWin.isMinimized()) appWindows.calendarWin.restore();
        appWindows.calendarWin.show();
        appWindows.calendarWin.focus();
        return;
    }
    appWindows.pendingCalendarSelection = selection ?? null;
    appWindows.calendarWin = createCalendarWindow(runtime.service.settings.theme);
    appWindows.calendarWin.on('closed', () => {
        appWindows.calendarWin = undefined;
        appWindows.pendingCalendarSelection = null;
    });
}

// ---------- Settings ----------

export function openSettings() {
    if (appWindows.welcomeWin && !runtime.service.settings.welcomeDone) {
        appWindows.welcomeWin.focus();
        return;
    }
    hidePopup();
    if (appWindows.settingsWin && !appWindows.settingsWin.isDestroyed()) {
        appWindows.settingsWin.show();
        appWindows.settingsWin.focus();
        return;
    }
    appWindows.settingsWin = createSettings(runtime.service.settings.theme);
    if (runtime.accounts?.primaryId)
        windowAccounts.set(appWindows.settingsWin.webContents, { id: runtime.accounts.primaryId });
    appWindows.settingsWin.on('closed', () => {
        appWindows.settingsWin = undefined;
        runtime.hotkeys.pause(false); // a recording left half-way must not leave the combinations off
    });
    appWindows.settingsWin.webContents.on('render-process-gone', () =>
        runtime.hotkeys.pause(false),
    );
}

/** First run: the settings, and when they are closed the widget shows itself once. */
export function openSettingsForSetup() {
    openSettings();
    appWindows.settingsWin?.once('closed', () => {
        if (!appWindows.popup?.isVisible()) showPopup();
    });
}

// ---------- Create meeting ----------

/**
 * Opens the "Create meeting" window, or focuses it. With a prefill (already validated by the
 * caller) an open window starts over with it; without one an open window is left as the person has it.
 */
export function openCreateMeeting(
    prefill?: CreateMeetingPrefill,
    accountId = runtime.accounts?.primaryId,
) {
    hidePopup();
    if (
        appWindows.createWin &&
        !appWindows.createWin.isDestroyed() &&
        prefill !== undefined &&
        runtime.accounts &&
        windowAccounts.get(appWindows.createWin.webContents)?.id !== accountId
    ) {
        appWindows.createWin.close();
    }
    if (appWindows.createWin && !appWindows.createWin.isDestroyed()) {
        if (prefill !== undefined) {
            appWindows.pendingPrefill = prefill;
            if (accountId) windowAccounts.set(appWindows.createWin.webContents, { id: accountId });
            appWindows.createWin.webContents.send(
                IPC.snapshot,
                snapshot(appWindows.createWin.webContents),
            );
            appWindows.createWin.webContents.send(IPC.createPrefill, prefill);
        }
        if (appWindows.createWin.isMinimized()) appWindows.createWin.restore();
        appWindows.createWin.show();
        appWindows.createWin.focus();
        return;
    }
    appWindows.pendingPrefill = prefill ?? null;
    appWindows.createWin = createMeetingWindow(runtime.service.settings.theme);
    if (accountId) windowAccounts.set(appWindows.createWin.webContents, { id: accountId });
    appWindows.createWin.on('closed', () => {
        appWindows.createWin = undefined;
        appWindows.pendingPrefill = null;
    });
}

// ---------- Free time search ----------

export function openAvailability() {
    hidePopup();
    if (appWindows.availabilityWin && !appWindows.availabilityWin.isDestroyed()) {
        appWindows.availabilityWin.show();
        appWindows.availabilityWin.focus();
        return;
    }
    appWindows.availabilityWin = createAvailability(runtime.service.settings.theme);
    if (runtime.accounts?.primaryId)
        windowAccounts.set(appWindows.availabilityWin.webContents, {
            id: runtime.accounts.primaryId,
        });
    appWindows.availabilityWin.on('closed', () => {
        appWindows.availabilityWin = undefined;
    });
}

// ---------- Meeting statistics ----------

export function openStats() {
    hidePopup();
    if (appWindows.statsWin && !appWindows.statsWin.isDestroyed()) {
        appWindows.statsWin.show();
        appWindows.statsWin.focus();
        return;
    }
    appWindows.statsWin = createStats(runtime.service.settings.theme);
    if (runtime.accounts?.primaryId)
        windowAccounts.set(appWindows.statsWin.webContents, { id: runtime.accounts.primaryId });
    appWindows.statsWin.on('closed', () => {
        appWindows.statsWin = undefined;
    });
}

// ---------- The tour on the first run ----------

export function openWelcome(firstRun: boolean) {
    hidePopup();
    if (appWindows.welcomeWin && !appWindows.welcomeWin.isDestroyed()) {
        appWindows.welcomeWin.show();
        appWindows.welcomeWin.focus();
        return;
    }
    // Older profiles may lack the tour flag. A replay must never offer to overwrite preferences.
    if (!firstRun) runtime.service.markWelcomeDone();
    appWindows.welcomeWin = createWelcome(runtime.service.settings.theme);
    appWindows.welcomeWin.on('closed', () => {
        appWindows.welcomeWin = undefined;
        // However it was closed — the last step, "Пропустить" or the window's own cross — it has been
        // seen, and it is not shown again by itself. Without a server there is still nothing to show,
        // so the settings open even for someone who skipped the tour.
        runtime.service.markWelcomeDone();
        if (firstRun && !DEMO) openSettingsForSetup();
    });
}
