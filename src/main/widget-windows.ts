import { type FindTimeRequest } from '../shared/find-time';
import { type CalendarSelection, type CreateMeetingPrefill, IPC } from '../shared/types';

import { DEMO } from './app-environment';
import { runtime } from './app-runtime';
import { snapshot } from './app-snapshot';
import { appWindows, windowAccounts } from './app-windows';
import { hidePopup, showPopup } from './popup-window';
import { guardUnsavedInput } from './unsaved-input';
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
    guardUnsavedInput(appWindows.calendarWin);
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
    guardUnsavedInput(appWindows.settingsWin);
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
    const current = appWindows.createWin;
    if (appWindows.closingEditor) {
        if (prefill) appWindows.closingEditor.next = { prefill, accountId };
        return;
    }
    if (current && !current.isDestroyed()) {
        if (prefill) {
            if (runtime.accounts && windowAccounts.get(current.webContents)?.id !== accountId) {
                // close() may return before closed. Never send another account's draft to this renderer.
                appWindows.closingEditor = { next: { prefill, accountId } };
                current.close();
                return;
            }
            appWindows.pendingPrefill = prefill;
            if (accountId) windowAccounts.set(current.webContents, { id: accountId });
            current.webContents.send(IPC.snapshot, snapshot(current.webContents));
            current.webContents.send(IPC.createPrefill, prefill);
        }
        if (current.isMinimized()) current.restore();
        current.show();
        current.focus();
        return;
    }
    appWindows.pendingPrefill = prefill ?? null;
    const editor = createMeetingWindow(runtime.service.settings.theme);
    appWindows.createWin = editor;
    guardUnsavedInput(editor, {
        onKeep: () => {
            appWindows.closingEditor = undefined; // the other account's draft is not waiting any more
        },
    });
    if (accountId) windowAccounts.set(editor.webContents, { id: accountId });
    editor.once('closed', () => {
        if (appWindows.createWin !== editor) return;
        appWindows.createWin = undefined;
        appWindows.pendingPrefill = null;
        const next = appWindows.closingEditor?.next;
        appWindows.closingEditor = undefined;
        if (
            next &&
            !runtime.quitting &&
            !runtime.service.settings.privacyMode &&
            (!next.accountId || runtime.accounts?.has(next.accountId))
        )
            openCreateMeeting(next.prefill, next.accountId);
    });
}

// ---------- Free time search ----------

/** `request` fills the search with the people of a letter; an open window starts over with them. */
export function openAvailability(
    request?: FindTimeRequest,
    accountId = runtime.accounts?.primaryId,
) {
    hidePopup();
    const pending = request ? { accountId, request } : null;
    const current = appWindows.availabilityWin;
    if (current && !current.isDestroyed()) {
        const moved =
            request &&
            runtime.accounts &&
            windowAccounts.get(current.webContents)?.id !== accountId;
        if (!moved) {
            if (request) {
                appWindows.pendingFindTime = pending;
                current.webContents.send(IPC.findTime, request);
            }
            current.show();
            current.focus();
            return;
        }
        // A search for another account starts in its own window, never in this renderer.
        current.destroy();
    }
    const created = createAvailability(runtime.service.settings.theme);
    appWindows.availabilityWin = created;
    if (accountId) windowAccounts.set(created.webContents, { id: accountId });
    // Set last: a window destroyed just above clears it on closing.
    appWindows.pendingFindTime = pending;
    created.on('closed', () => {
        if (appWindows.availabilityWin !== created) return;
        appWindows.availabilityWin = undefined;
        appWindows.pendingFindTime = null;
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
