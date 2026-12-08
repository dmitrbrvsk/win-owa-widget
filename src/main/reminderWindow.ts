import { type BrowserWindow } from 'electron';
import { existsSync } from 'node:fs';
import nodePath from 'node:path';

import { type CalendarEvent, IPC, type ReminderPayload, type ReminderStyle } from '../shared/types';

import { toastsSupported } from './toasts';

/** Installed Windows builds have a Start menu shortcut that can receive native notifications. */
export function reminderAsToast(style: ReminderStyle): boolean {
    if (style === 'window' || !toastsSupported()) return false;
    if (style === 'system') return true;
    return (
        process.platform === 'win32' &&
        existsSync(nodePath.join(nodePath.dirname(process.execPath), 'Uninstall OWA Widget.exe'))
    );
}

export class ReminderWindow {
    window?: BrowserWindow;
    private ready = false;
    private pending?: ReminderPayload & { displayed: (events: CalendarEvent[]) => void };

    constructor(
        private readonly create: () => BrowserWindow,
        private readonly visibleEvents: (events: CalendarEvent[]) => CalendarEvent[],
    ) {}

    get events() {
        return this.pending?.events;
    }

    payload(): ReminderPayload | null {
        return this.pending ? { events: this.visibleEvents(this.pending.events) } : null;
    }

    close() {
        this.pending = undefined;
        this.window?.close();
    }

    filter(keep: (event: CalendarEvent) => boolean) {
        const { pending } = this;
        if (!pending) return;
        const events = pending.events.filter(keep);
        if (events.length === pending.events.length) return;
        if (events.length) this.show(events, pending.displayed);
        else this.close();
    }

    show(events: CalendarEvent[], displayed: (events: CalendarEvent[]) => void) {
        this.pending = { events, displayed };
        if (!this.window || this.window.isDestroyed()) {
            const win = this.create();
            this.window = win;
            this.ready = false;
            win.on('closed', () => {
                if (this.window !== win) return;
                this.window = undefined;
                this.pending = undefined;
            });
            win.once('ready-to-show', () => {
                if (this.window !== win) return;
                this.ready = true;
                this.present(win);
            });
        } else if (this.ready) {
            this.present(this.window);
        }
    }

    private present(win: BrowserWindow) {
        const { pending } = this;
        if (!pending) return;
        win.webContents.send(IPC.reminder, { events: this.visibleEvents(pending.events) });
        win.showInactive();
        if (win.isVisible()) pending.displayed(pending.events);
    }
}
