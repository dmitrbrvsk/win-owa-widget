// A page with unsaved input holds back its unload; only the person may throw that input away.
import { type BrowserWindow, dialog } from 'electron';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';

interface Guard {
    /** Undoes whatever was waiting for the window to go. */
    onKeep?: () => void;
    /** False when nobody asked for the close: the window then simply stays. */
    shouldAsk?: () => boolean;
}

/** Asks before such a window closes. */
export function guardUnsavedInput(
    win: BrowserWindow,
    { onKeep, shouldAsk = () => true }: Guard = {},
) {
    win.webContents.on('will-prevent-unload', (event) => {
        if (!shouldAsk()) return;
        const ru = uiLang() === 'ru';
        const answer = dialog.showMessageBoxSync(win, {
            type: 'warning',
            title: 'OWA Widget',
            message: ru ? 'Закрыть без сохранения?' : 'Close without saving?',
            detail: ru ? 'Введенные данные пропадут.' : 'What you typed will be lost.',
            buttons: ru ? ['Вернуться', 'Закрыть'] : ['Go back', 'Close'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        });
        // Preventing this event overrides the page: the unload goes ahead.
        if (answer === 1) {
            event.preventDefault();
            return;
        }
        runtime.quitting = false; // a refused quit leaves the app running
        onKeep?.();
    });
}
