import { app, type BrowserWindow, dialog } from 'electron';

import { meetingCancelText, meetingConfirmText } from '../shared/meeting-confirm';
import { replyConfirmText } from '../shared/reply-text';
import {
    type CalendarEvent,
    type CreateMeetingInput,
    type EditMeetingInput,
    type MeetingBefore,
    type MeetingReplyInput,
} from '../shared/types';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { appWindows, withWindowDialog } from './app-windows';
import { calendarRevision } from './calendar-context';
import { confirmMeetingChange } from './change-confirmation';
import { connectionPrompts } from './connection-prompts';
import { log } from './log';

/** One native confirmation at a time: a page that keeps asking cannot stack dialogs on the person. */
let modalOpen = false;

export async function askNative(
    options: Electron.MessageBoxOptions,
    parent?: BrowserWindow,
): Promise<number> {
    if (modalOpen) throw new Error('Уже открыто окно подтверждения — ответьте на него');
    modalOpen = true;
    const revision = calendarRevision();
    try {
        const { response } =
            parent && !parent.isDestroyed()
                ? await withWindowDialog(parent, () => dialog.showMessageBox(parent, options))
                : await dialog.showMessageBox(options);
        if (revision !== calendarRevision())
            throw new Error('Аккаунт изменился: повторите действие');
        return response;
    } finally {
        modalOpen = false;
    }
}

export const prompts = connectionPrompts(askNative, uiLang);

/**
 * "Send the invitations?" in a native dialog built from the validated meeting. The window cannot
 * click it. The default (and Esc) is "Cancel". Returns true only when the person pressed "Send".
 */
export async function confirmInvitations(
    meeting: CreateMeetingInput,
    accountId?: string,
): Promise<boolean> {
    // Development only (never in an installed build): the end-to-end test runs under a bare X server
    // where nobody can click a native dialog, so it asks for the "Send" answer by environment variable.
    if (!app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1') {
        log.warn(
            'createMeeting: confirmation answered automatically (OWA_E2E_AUTOCONFIRM, development build)',
        );
        return true;
    }
    const text = meetingConfirmText(meeting, uiLang());
    const account = runtime.accounts?.summaries().find((entry) => entry.id === accountId);
    const source = uiLang() === 'en' ? 'Exchange account' : 'Аккаунт Exchange';
    const parent =
        appWindows.createWin && !appWindows.createWin.isDestroyed()
            ? appWindows.createWin
            : undefined;
    const answer = await askNative(
        {
            type: 'question',
            title: 'OWA Widget',
            message: text.message,
            detail: account ? [source, account.label, '', text.detail].join('\n') : text.detail,
            buttons: text.buttons,
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        },
        parent,
    );
    return answer === 1;
}

/** "Save the change?" — built in the main process from the meeting as it is and as it would become. */
export function confirmChange(
    before: MeetingBefore,
    after: EditMeetingInput,
    fields: readonly string[],
    warning = '',
) {
    return confirmMeetingChange({
        before,
        after,
        fields,
        warning,
        lang: uiLang(),
        auto: !app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1',
        parent:
            appWindows.createWin && !appWindows.createWin.isDestroyed()
                ? appWindows.createWin
                : undefined,
        ask: askNative,
    });
}

/** The answer with words goes to the organizer's mailbox: the person reads the exact text first, in a dialog the page cannot click. */
export async function confirmReply(
    event: CalendarEvent,
    reply: MeetingReplyInput,
    parent?: BrowserWindow,
): Promise<boolean> {
    if (!app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1') {
        log.warn(
            'replyToMeeting: confirmation answered automatically (OWA_E2E_AUTOCONFIRM, development build)',
        );
        return true;
    }
    const text = replyConfirmText(event, reply, uiLang());
    return (
        (await askNative(
            {
                type: 'question',
                title: 'OWA Widget',
                message: text.message,
                detail: text.detail,
                buttons: text.buttons,
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            },
            parent,
        )) === 1
    );
}

/** "Call the meeting off?" — the one answer that mails everybody at once, so it is asked plainly. */
export async function confirmCancellation(before: MeetingBefore, count: number): Promise<boolean> {
    if (!app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1') {
        log.warn(
            'cancelMeeting: confirmation answered automatically (OWA_E2E_AUTOCONFIRM, development build)',
        );
        return true;
    }
    const text = meetingCancelText(before, count, uiLang());
    return (
        (await askNative({
            type: 'warning',
            title: 'OWA Widget',
            message: text.message,
            detail: text.detail,
            buttons: text.buttons,
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        })) === 1
    );
}
