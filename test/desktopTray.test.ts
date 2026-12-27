import { expect, it, vi } from 'vitest';

import { IPC } from '../src/shared/types';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

type Widget = Awaited<ReturnType<typeof bootWidget>>;
function item(h: Widget, label: RegExp) {
    const entry = h.menu.buildFromTemplate.mock.calls
        .at(-1)?.[0]
        .find((x) => x.label && label.test(x.label));
    if (!entry?.click) throw new Error(String(label));
    return entry;
}
function key(h: Widget, keyName: string) {
    const shortcut = h.shortcuts.register.mock.calls.find(
        ([name]) => name === `Ctrl+Alt+${keyName}`,
    );
    if (!shortcut) throw new Error(keyName);
    shortcut[1]();
}
it.each([
    [/Create meeting/, 'create'],
    [/Calendar/, 'calendar'],
    [/Find free time/, 'availability'],
    [/Meeting statistics/, 'stats'],
    [/Settings/, 'settings'],
] as const)('opens %s from the system tray', async (label, route) => {
    // Arrange
    const h = await bootWidget();

    // Act
    item(h, label).click?.();

    // Assert
    expect(h.win(route).webContents.mainFrame.url).toContain(`#/${route}`);
});

it('toggles the popup with the global shortcut and requests its palette', async () => {
    // Arrange
    const h = await bootWidget();
    item(h, /^Open$/).click?.();

    // Act
    key(h, 'W');
    const hidden = !h.win('popup').visible;
    key(h, 'W');
    key(h, 'P');
    h.ready();
    key(h, 'N');

    // Assert
    expect(hidden).toBe(true);
    expect(h.win('popup').webContents.send).toHaveBeenCalledWith(IPC.paletteRequested);
    expect(h.win('create')).toBeDefined();
});

it('releases hotkeys during recording and restores them after a renderer crash', async () => {
    // Arrange
    const h = await bootWidget();
    await h.call('popup', 'openSettings');
    h.shortcuts.register.mockClear();

    // Act
    await h.call('settings', 'pauseHotkeys', true);
    const paused = h.shortcuts.register.mock.calls.length;
    h.shortcuts.register.mockReturnValueOnce(false);
    h.win('settings').webContents.emit(
        'render-process-gone',
        {},
        { reason: 'crashed', exitCode: 1 },
    );
    const snap = await h.snap();

    // Assert
    expect(paused).toBe(0);
    expect(h.shortcuts.register).toHaveBeenCalledTimes(4);
    expect(snap.hotkeyProblems).toEqual(['join']);
});

it('hides meeting links and blocks palette and copy in private mode', async () => {
    // Arrange
    const h = await bootWidget();

    // Act
    key(h, 'P');
    item(h, /Privacy mode/).click?.();
    key(h, 'J');
    h.ready();
    key(h, 'P');

    // Assert
    expect(h.win('popup').visible).toBe(true);
    expect(h.shell.openExternal).not.toHaveBeenCalled();
    expect(h.win('popup').webContents.send).not.toHaveBeenCalledWith(IPC.paletteRequested);
    expect(item(h, /Copy availability/).enabled).toBe(false);
    expect(() => item(h, /^Join/)).toThrow();
});

it('uses the same current conference from the tray and the join shortcut', async () => {
    // Arrange
    const h = await online();

    // Act
    item(h, /^Join/).click?.();
    key(h, 'J');
    h.ready();
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(h.shell.openExternal).toHaveBeenCalledTimes(2);
    expect(h.shell.openExternal).toHaveBeenLastCalledWith(h.events[2].joinUrl);
});

it('refreshes work events and shares free times from the tray', async () => {
    // Arrange
    const h = await online();
    h.client.fetchCalendarView.mockClear();

    // Act
    item(h, /Refresh/).click?.();
    await vi.advanceTimersByTimeAsync(0);
    item(h, /Copy availability/).click?.();
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(h.client.fetchCalendarView).toHaveBeenCalledOnce();
    expect(h.clipboard.writeText).toHaveBeenCalledOnce();
    expect(h.notifications.showToast.mock.calls.at(-1)?.[0].title).toBe('Availability copied');
});

it('copies demo free time with the Russian tray action', async () => {
    // Arrange
    const h = await bootWidget(true, 'ru');

    // Act
    item(h, /Скопировать окна/).click?.();
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(h.clipboard.writeText).toHaveBeenCalledOnce();
});

it.each(['resume', 'close'])(
    'only lets settings suspend shortcuts and restores them on %s',
    async (action) => {
        // Arrange
        const h = await bootWidget();
        await h.call('popup', 'openSettings');
        const { register, unregisterAll } = h.shortcuts;
        const keys = () => register.mock.calls.map(([name]) => name);
        const initial = keys();
        register.mockClear();
        unregisterAll.mockClear();

        // Act
        await h.call('popup', 'pauseHotkeys', true);
        const unauthorized = unregisterAll.mock.calls.length;
        await h.call('settings', 'pauseHotkeys', true);
        await h.call('settings', 'pauseHotkeys', true);
        await h.call('popup', 'pauseHotkeys', false);
        const paused = [unregisterAll.mock.calls.length, register.mock.calls.length];
        if (action === 'resume') await h.call('settings', 'pauseHotkeys', false);
        else h.win('settings').close();

        // Assert
        expect(unauthorized).toBe(0);
        expect(paused).toEqual([1, 0]);
        expect(initial.length).toBeGreaterThan(0);
        expect(keys()).toEqual(initial);
    },
);

it('registers the configured combinations once and releases them on quit', async () => {
    // Arrange
    const h = await bootWidget();
    const keys = Object.values((await h.snap()).settings.hotkeys).filter(Boolean);
    const { register, unregisterAll } = h.shortcuts;
    unregisterAll.mockClear();

    // Act
    h.app.emit('before-quit');
    h.app.emit('will-quit');

    // Assert
    expect(register.mock.calls.map(([name]) => name).toSorted()).toEqual(keys.toSorted());
    expect(unregisterAll).toHaveBeenCalledOnce();
});

it('keeps the join items of the tray menu in step with the clock', async () => {
    // Arrange
    const h = await online();
    // A rare sync: nothing but the clock changes while the meeting comes and goes.
    await h.save({ syncIntervalMinutes: 1440 });
    const now = Date.now();
    const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
    await h.sync([
        {
            ...h.events[2],
            title: 'Later call',
            joinUrl: 'https://meet.example.org/room',
            start: at(20),
            end: at(30),
        },
    ]);
    const pass = (minutes: number) => vi.advanceTimersByTimeAsync(minutes * 60_000);
    const offered = () =>
        h.menu.buildFromTemplate.mock.lastCall![0].some((entry) =>
            entry.label?.includes('Later call'),
        );
    const before = offered();

    // Act
    await pass(15);
    const during = offered();
    h.tray.setContextMenu.mockClear();
    await pass(1);
    const rebuiltWithoutChange = h.tray.setContextMenu.mock.calls.length;
    await pass(15);

    // Assert
    expect(before).toBe(false);
    expect(during).toBe(true);
    expect(rebuiltWithoutChange).toBe(0);
    expect(offered()).toBe(false);
});
