import { nativeTheme } from 'electron';

import { isEffectivelyCancelled } from '../shared/events';
import { type AppSettings } from '../shared/types';

import { dropAccountNotifications } from './appReminders';
import { runtime } from './appRuntime';
import { clearOpenableLinks } from './appSnapshot';
import { appWindows, forgetDrafts, windowAccounts } from './appWindows';
import { broadcast } from './broadcast';
import { type CalendarAccounts } from './calendarAccounts';
import { calendarEvents } from './calendarContext';
import { type CalendarService } from './calendarService';
import { changeCenter } from './changeCenter';
import { notifyChanges, toldChanges } from './eventNotifications';
import { refreshMini } from './miniWindow';
import { cancelPopupRelease } from './popupWindow';
import { syncLoginItem } from './preferenceIpc';
import { watches } from './scheduling';
import { readTaskbarTheme } from './taskbarTheme';
import { closeAllToasts } from './toasts';
import { refreshTray } from './trayIcon';
import { popupSize } from './windows';

export function connectCalendar(lifecycle: CalendarAccounts | CalendarService) {
    lifecycle.on('changed', () => {
        // A reminder refers to one occurrence. A moved occurrence gets a new reminder.
        appWindows.reminderWindow?.filter((shown) =>
            calendarEvents().some(
                (event) =>
                    event.id === shown.id &&
                    event.start === shown.start &&
                    !isEffectivelyCancelled(event) &&
                    event.responseType !== 'declined',
            ),
        );
        broadcast();
    });
    // The icon follows the clock: once the calendar is known, whenever it changes, and every few seconds.
    lifecycle.on('changed', () => refreshTray());
    setInterval(() => refreshTray(), 15_000);
    setInterval(() => {
        void watches.tick();
    }, 30_000);
    refreshTray();
    lifecycle.on('changes', notifyChanges);
    const resetChanges = (accountId?: string) => {
        if (!changeCenter.clear(accountId)) appWindows.changesWin?.close();
    };
    lifecycle.on('cacheCleared', (accountId?: string) => {
        if (!accountId) toldChanges.clear();
        resetChanges(accountId);
    });
    const forgetOpenMeetings = (id?: string) => {
        resetChanges(id);
        watches.clear();
        // No selected card, search result, reminder or draft from the previous identity stays on screen.
        cancelPopupRelease();
        forgetDrafts(id);
        if (
            !id ||
            (appWindows.pendingCalendarSelection?.eventId &&
                calendarEvents().every(
                    (event) => event.id !== appWindows.pendingCalendarSelection?.eventId,
                ))
        )
            appWindows.pendingCalendarSelection = null;
        if (id) dropAccountNotifications(id);
        else {
            appWindows.reminderWindow.close();
            runtime.activeReminderToast = undefined;
            closeAllToasts();
        }
        for (const win of [
            appWindows.popup,
            appWindows.calendarWin,
            appWindows.createWin,
            appWindows.availabilityWin,
            appWindows.statsWin,
        ]) {
            if (
                win &&
                !win.isDestroyed() &&
                (!id || windowAccounts.get(win.webContents)?.id === id)
            )
                win.close();
        }
        clearOpenableLinks();
        if (!id) runtime.reminders?.reset();
        refreshMini();
    };
    lifecycle.on(
        'accountChanged',
        runtime.accounts ? forgetOpenMeetings : () => forgetOpenMeetings(),
    );
    runtime.accounts?.on('removed', (id: string, owner: string) => {
        runtime.extras.forget(owner);
        forgetOpenMeetings(id);
    });
    readTaskbarTheme();
    nativeTheme.on('updated', readTaskbarTheme);
    lifecycle.on('settings', (prev: AppSettings, next: AppSettings) => {
        if (next.privacyMode || !next.notifyChanges) resetChanges();
        if (!prev.privacyMode && next.privacyMode) {
            watches.clear();
            runtime.activeReminderToast = undefined;
            closeAllToasts();
        }
        nativeTheme.themeSource = next.theme;
        if (prev.popupSize !== next.popupSize && appWindows.popup) {
            const { width, height } = popupSize(next.popupSize);
            appWindows.popup.setSize(width, height);
        }
        syncLoginItem(prev.launchAtLogin, next.launchAtLogin);
        refreshTray();
        runtime.hotkeys.apply(next.hotkeys);
    });
}
