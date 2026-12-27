import { type BrowserWindow } from 'electron';

import { type FindTimeRequest } from '../shared/find-time';
import { type CalendarSelection, type CreateMeetingPrefill } from '../shared/types';

import { type registerMail } from './mail-ipc';
import { type ReminderWindow } from './reminder-window';

class WindowState {
    popup: BrowserWindow | undefined;

    calendarWin: BrowserWindow | undefined;

    pendingCalendarSelection: CalendarSelection | null = null;

    settingsWin: BrowserWindow | undefined;

    createWin: BrowserWindow | undefined;

    /** What the "Create meeting" window was last asked to start with; it asks for it when it opens. */
    pendingPrefill: CreateMeetingPrefill | null = null;
    /** The people of a letter for the free time search, bound to the account of that letter. */
    pendingFindTime: { accountId?: string; request: FindTimeRequest } | null = null;

    /** While the previous editor is closing, only the last requested draft is kept. */
    closingEditor: { next?: { prefill: CreateMeetingPrefill; accountId?: string } } | undefined;

    availabilityWin: BrowserWindow | undefined;

    changesWin: BrowserWindow | undefined;

    statsWin: BrowserWindow | undefined;

    mail: ReturnType<typeof registerMail> | undefined;

    welcomeWin: BrowserWindow | undefined;

    reminderWindow!: ReminderWindow;

    lastPopupHide = 0;
    popupDialogs = 0;

    /** When the native "Copy…" menu of a meeting was opened (0: none). The menu takes the focus from the popup, which would hide it. */
    meetingMenuOpenedAt = 0;

    mini: { win: BrowserWindow; owner: string } | undefined;
}

export const appWindows = new WindowState();

// A native dialog takes focus away from its parent without dismissing the meeting card.
export async function withWindowDialog<T>(parent: BrowserWindow, show: () => Promise<T>) {
    if (parent !== appWindows.popup) return show();
    appWindows.popupDialogs += 1;
    try {
        return await show();
    } finally {
        appWindows.popupDialogs -= 1;
    }
}

export const windowAccounts = new WeakMap<Electron.WebContents, { id: string }>();

export function forgetDrafts(accountId?: string) {
    const { createWin, closingEditor } = appWindows;
    if (!accountId || (createWin && windowAccounts.get(createWin.webContents)?.id === accountId))
        appWindows.pendingPrefill = null;
    if (!accountId || appWindows.pendingFindTime?.accountId === accountId)
        appWindows.pendingFindTime = null;
    if (closingEditor && (!accountId || closingEditor.next?.accountId === accountId))
        closingEditor.next = undefined;
}
