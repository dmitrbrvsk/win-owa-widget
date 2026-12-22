import { type BrowserWindow } from 'electron';

import { type CalendarSelection, type CreateMeetingPrefill } from '../shared/types';

import { type registerMail } from './mailIpc';
import { type ReminderWindow } from './reminderWindow';

class WindowState {
    popup: BrowserWindow | undefined;

    calendarWin: BrowserWindow | undefined;

    pendingCalendarSelection: CalendarSelection | null = null;

    settingsWin: BrowserWindow | undefined;

    createWin: BrowserWindow | undefined;

    /** What the "Create meeting" window was last asked to start with; it asks for it when it opens. */
    pendingPrefill: CreateMeetingPrefill | null = null;

    /** While the previous editor is closing, only the last requested draft is kept. */
    closingEditor: { next?: { prefill: CreateMeetingPrefill; accountId?: string } } | undefined;

    availabilityWin: BrowserWindow | undefined;

    statsWin: BrowserWindow | undefined;

    mail: ReturnType<typeof registerMail> | undefined;

    welcomeWin: BrowserWindow | undefined;

    reminderWindow!: ReminderWindow;

    lastPopupHide = 0;

    /** When the native "Copy…" menu of a meeting was opened (0: none). The menu takes the focus from the popup, which would hide it. */
    meetingMenuOpenedAt = 0;

    mini: { win: BrowserWindow; owner: string } | undefined;
}

export const appWindows = new WindowState();

export const windowAccounts = new WeakMap<Electron.WebContents, { id: string }>();

export function forgetDrafts(accountId?: string) {
    const { createWin, closingEditor } = appWindows;
    if (!accountId || (createWin && windowAccounts.get(createWin.webContents)?.id === accountId))
        appWindows.pendingPrefill = null;
    if (closingEditor && (!accountId || closingEditor.next?.accountId === accountId))
        closingEditor.next = undefined;
}
