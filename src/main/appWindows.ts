import { type BrowserWindow } from 'electron';

import { type CalendarSelection, type CreateMeetingPrefill } from '../shared/types';

import { type ReminderWindow } from './reminderWindow';

class WindowState {
    popup: BrowserWindow | undefined;

    calendarWin: BrowserWindow | undefined;

    pendingCalendarSelection: CalendarSelection | null = null;

    settingsWin: BrowserWindow | undefined;

    createWin: BrowserWindow | undefined;

    /** What the "Create meeting" window was last asked to start with; it asks for it when it opens. */
    pendingPrefill: CreateMeetingPrefill | null = null;

    availabilityWin: BrowserWindow | undefined;

    statsWin: BrowserWindow | undefined;

    welcomeWin: BrowserWindow | undefined;

    reminderWindow!: ReminderWindow;

    lastPopupHide = 0;

    /** When the native "Copy…" menu of a meeting was opened (0: none). The menu takes the focus from the popup, which would hide it. */
    meetingMenuOpenedAt = 0;

    mini: { win: BrowserWindow; owner: string } | undefined;
}

export const appWindows = new WindowState();

export const windowAccounts = new WeakMap<Electron.WebContents, { id: string }>();
