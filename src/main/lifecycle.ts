import { type BrowserWindow, nativeTheme } from 'electron';

import { currentReminder } from '../shared/events';
import { type AppSettings } from '../shared/types';

import { dropAccountNotifications } from './app-reminders';
import { runtime } from './app-runtime';
import { clearOpenableLinks } from './app-snapshot';
import { appWindows, forgetDrafts, windowAccounts } from './app-windows';
import { broadcast } from './broadcast';
import { type CalendarAccounts } from './calendar-accounts';
import { calendarEvents } from './calendar-context';
import { type CalendarService } from './calendar-service';
import { changeCenter } from './change-center';
import { notifyChanges, toldChanges } from './event-notifications';
import { refreshMini } from './mini-window';
import { cancelPopupRelease } from './popup-window';
import { syncLoginItem } from './preference-ipc';
import { watches } from './scheduling';
import { readTaskbarTheme } from './taskbar-theme';
import { closeAllToasts } from './toasts';
import { refreshTray } from './tray-icon';
import { refreshTrayMenu } from './tray-menu';
import { popupSize } from './windows';

export function connectCalendar(lifecycle: CalendarAccounts | CalendarService) {
    lifecycle.on('changed', () => {
        // A reminder refers to one occurrence. A moved occurrence gets a new reminder.
        appWindows.reminderWindow?.filter((shown) => !!currentReminder(shown, calendarEvents()));
        broadcast();
    });
    // The icon follows the clock: once the calendar is known, whenever it changes, and every few seconds.
    // So do the join items of its menu.
    lifecycle.on('changed', () => refreshTray());
    setInterval(() => {
        refreshTray();
        refreshTrayMenu();
    }, 15_000);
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
        const showsThat = (win: BrowserWindow | undefined): win is BrowserWindow =>
            !!win && !win.isDestroyed() && (!id || windowAccounts.get(win.webContents)?.id === id);
        for (const win of [
            appWindows.popup,
            appWindows.calendarWin,
            appWindows.createWin,
            appWindows.availabilityWin,
            appWindows.statsWin,
        ]) {
            if (showsThat(win)) win.close();
        }
        // Not close(): a draft of the account that left cannot be sent, so there is nothing to ask.
        if (showsThat(appWindows.mail?.window)) appWindows.mail?.invalidate();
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
        if (!next.mailEnabled || next.privacyMode) appWindows.mail?.invalidate();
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
