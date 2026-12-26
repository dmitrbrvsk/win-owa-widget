import { type BrowserWindow } from 'electron';
import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import { reminderAsToast, ReminderWindow } from '../src/main/reminder-window';
import { IPC } from '../src/shared/types';

const supported = vi.hoisted(() => vi.fn());
vi.mock('../src/main/toasts', () => ({ toastsSupported: supported }));
function windowStub() {
    // eslint-disable-next-line unicorn/prefer-event-target -- BrowserWindow dispatches named Node events.
    return Object.assign(new EventEmitter(), {
        isDestroyed: vi.fn(() => false),
        showInactive: vi.fn(),
        isVisible: vi.fn(() => true),
        close: vi.fn(),
        webContents: { send: vi.fn() },
    });
}
it('acknowledges only visible reminders and filters previously displayed events', () => {
    // Arrange
    const win = windowStub();
    const displayed = vi.fn();
    const reminder = new ReminderWindow(
        () => win as unknown as BrowserWindow,
        (events) => events.map((e) => ({ ...e, title: 'Busy' })),
    );
    const events = demoEvents().slice(0, 2);
    win.isVisible.mockReturnValueOnce(false);

    // Act
    reminder.filter(() => false);
    reminder.show(events, displayed);
    reminder.show(events, displayed);
    const pending = reminder.payload();
    win.emit('ready-to-show');
    reminder.filter(() => true);
    reminder.filter((e) => e.id === events[0].id);
    const kept = reminder.events;
    reminder.filter(() => false);

    // Assert
    expect(pending?.events[0].title).toBe('Busy');
    expect(win.webContents.send).toHaveBeenNthCalledWith(1, IPC.reminder, pending);
    expect(displayed).toHaveBeenCalledExactlyOnceWith([events[0]]);
    expect(kept).toEqual([events[0]]);
    expect(win.close).toHaveBeenCalledOnce();
    expect(reminder.payload()).toBeNull();
});

it('ignores stale callbacks from a replaced reminder window', () => {
    // Arrange
    const first = windowStub();
    const second = windowStub();
    const create = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const reminder = new ReminderWindow(create, (events) => events);
    const shown = vi.fn();
    const events = demoEvents();

    // Act
    reminder.show(events, shown);
    first.isDestroyed.mockReturnValue(true);
    reminder.show(events, shown);
    first.emit('closed');
    first.emit('ready-to-show');
    const pending = reminder.events;
    reminder.close();
    second.emit('ready-to-show');
    second.emit('closed');

    // Assert
    expect(pending).toBe(events);
    expect(shown).not.toHaveBeenCalled();
    expect(reminder.window).toBeUndefined();
});

it.each([true, false])('requires native support for system reminders (%s)', (available) => {
    // Arrange
    supported.mockReturnValue(available);

    // Act
    const native = reminderAsToast('system');
    const custom = reminderAsToast('window');

    // Assert
    expect(native).toBe(available);
    expect(custom).toBe(false);
});

it.each([true, false])(
    'keeps call alerts separate from reminder acknowledgement (alert first %s)',
    (first) => {
        const win = windowStub();
        const displayed = vi.fn();
        const window = new ReminderWindow(
            () => win as unknown as BrowserWindow,
            (events) => events,
        );
        const [regular, call] = demoEvents();
        call.start = new Date(Date.now() + 60_000).toISOString();
        if (first) window.alert(call, 'missing');
        window.show([regular], displayed);
        if (!first) window.alert(call, 'missing');
        expect(window.payload()?.events).toHaveLength(2);
        expect(window.payload()?.callAlerts).toEqual([{ id: call.id, kind: 'missing' }]);
        expect(displayed).not.toHaveBeenCalled();
        win.emit('ready-to-show');
        window.alert(call, 'switch');
        expect(displayed).toHaveBeenCalledExactlyOnceWith([regular]);
        expect(window.payload()?.callAlerts).toEqual([{ id: call.id, kind: 'switch' }]);
    },
);

it.each([true, false])(
    'retains the regular sound for the same occurrence (warning first %s)',
    (warningFirst) => {
        const win = windowStub();
        const displayed = vi.fn();
        const reminder = new ReminderWindow(
            () => win as unknown as BrowserWindow,
            (events) => events,
        );
        const [event] = demoEvents();
        if (warningFirst) {
            reminder.alert(event, 'missing');
            expect(reminder.payload()?.regularIds).toEqual([]);
        }
        reminder.show([event], displayed);
        if (!warningFirst) reminder.alert(event, 'switch');
        win.emit('ready-to-show');
        expect(reminder.payload()?.regularIds).toEqual([event.id]);
        expect(reminder.payload()?.callAlerts).toHaveLength(1);
        expect(displayed).toHaveBeenCalledExactlyOnceWith([event]);
    },
);
