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
        if (!this.pending) return null;
        const { events, callAlerts, regularIds } = this.pending;
        return {
            events: this.visibleEvents(events),
            ...(callAlerts && { callAlerts, regularIds }),
        };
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
        if (events.length)
            this.update(
                events,
                pending.displayed,
                pending.callAlerts?.filter((a) => events.some((e) => e.id === a.id)),
                pending.regularIds?.filter((id) => events.some((e) => e.id === id)),
            );
        else this.close();
    }

    alert(event: CalendarEvent, kind: 'switch' | 'missing') {
        const { pending } = this;
        const others = pending?.events.filter((e) => e.id !== event.id) ?? [];
        const alerts = pending?.callAlerts?.filter((a) => a.id !== event.id) ?? [];
        const regular = pending?.regularIds ?? pending?.events.map((e) => e.id) ?? [];
        const sameStart = pending?.events.some((e) => e.id === event.id && e.start === event.start);
        this.update(
            [event, ...others],
            pending?.displayed ?? (() => {}),
            [{ id: event.id, kind }, ...alerts],
            regular.filter((id) => id !== event.id || sameStart),
        );
    }

    show(events: CalendarEvent[], displayed: (events: CalendarEvent[]) => void) {
        const { pending } = this;
        const alerts = pending?.callAlerts;
        const others =
            pending?.events.filter(
                (e) =>
                    alerts?.some((a) => a.id === e.id) &&
                    events.every((due) => due.id !== e.id) &&
                    Date.parse(e.start) > Date.now(),
            ) ?? [];
        const combined = others.length ? [...events, ...others] : events;
        const current = alerts?.filter((a) => combined.some((e) => e.id === a.id));
        this.update(
            combined,
            (shown) => {
                // Call checks have their own schedule and cannot consume a regular reminder.
                const due = events.filter((e) =>
                    shown.some((s) => e.id === s.id && e.start === s.start),
                );
                if (due.length) displayed(due);
            },
            current?.length ? current : undefined,
            events.map((e) => e.id),
        );
    }

    private update(
        events: CalendarEvent[],
        displayed: (events: CalendarEvent[]) => void,
        callAlerts?: ReminderPayload['callAlerts'],
        regularIds?: string[],
    ) {
        this.pending = { events, displayed, callAlerts, regularIds };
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
        win.webContents.send(IPC.reminder, this.payload());
        win.showInactive();
        if (win.isVisible()) {
            const acknowledge = pending.displayed;
            pending.displayed = () => {};
            acknowledge(pending.events);
        }
    }
}
