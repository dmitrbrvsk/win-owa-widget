import { app } from 'electron';

import { IPC } from '../shared/types';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { calendarContext, eventTarget } from './calendar-context';
import { handle } from './ipc-handlers';
import { askNative } from './meeting-dialogs';
import { SlidingWindow } from './meeting-gate';

/** Saving a note is a human action too: autosave writes once a pause in typing, not many times a second. */
const noteWrites = new SlidingWindow(60, 60_000);

export function registerNotesIpc() {
    // Notes are the person's own and stay on this computer: reading and writing them is local, and a
    // page that writes in a loop is slowed down rather than allowed to rewrite the encrypted file endlessly.
    handle(IPC.getNote, (_e, raw) => {
        if (runtime.service.settings.privacyMode) return '';
        const { calendar, id } = eventTarget(raw);
        return calendar.getNote(id);
    });
    handle(IPC.setNote, (_e, id, text) => {
        if (!noteWrites.allows(Date.now())) throw new Error('Слишком часто: подождите секунду');
        noteWrites.take(Date.now());
        if (typeof text !== 'string') throw new TypeError('Заметка должна быть текстом');
        const target = eventTarget(id);
        target.calendar.setNote(target.id, text);
    });
    handle(IPC.clearNotes, async (e) => {
        const { calendar, check } = calendarContext(e.sender);
        const count = calendar.noteIds().length;
        if (count === 0) return 0;
        const lang = uiLang();
        if (!app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1')
            return calendar.clearNotes(); // development build only, like the other confirmations
        const answer = await askNative({
            type: 'warning',
            title: 'OWA Widget',
            message:
                lang === 'en'
                    ? 'Delete meeting notes for the current account?'
                    : 'Удалить заметки к встречам текущего аккаунта?',
            detail:
                lang === 'en'
                    ? `Notes to delete: ${count}. This cannot be undone.`
                    : `Будет удалено заметок: ${count}. Это нельзя отменить.`,
            buttons: lang === 'en' ? ['Cancel', 'Delete'] : ['Отмена', 'Удалить'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        });
        if (answer !== 1) return 0;
        check();
        return calendar.clearNotes();
    });
}
