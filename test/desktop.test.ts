import { expect, it, vi } from 'vitest';

import { IPC } from '../src/shared/types';

import { bootWidget } from './widgetRuntime';

it('starts with the real demo calendar, isolated renderer and offline Electron transport', async () => {
    // Arrange
    const h = await bootWidget();

    // Act
    const snap = await h.snap();

    // Assert
    expect(snap.demo).toBe(true);
    expect(snap.events.length).toBeGreaterThan(0);
    expect(h.net.request).not.toHaveBeenCalled();
    expect(h.win('popup').options).toMatchObject({
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
});

it('debounces tray clicks and releases an idle popup only after its grace period', async () => {
    // Arrange
    const h = await bootWidget();
    const popup = h.win('popup');

    // Act
    popup.emit('ready-to-show');
    const initial = popup.visible;
    popup.webContents.isDevToolsOpened.mockReturnValueOnce(true);
    popup.emit('blur');
    const devToolsVisible = popup.visible;
    popup.emit('blur');
    h.tray.emit('click');
    const bounced = popup.visible;
    await vi.advanceTimersByTimeAsync(300);
    h.tray.emit('click');
    await vi.advanceTimersByTimeAsync(600);
    const reused = popup.visible;
    h.tray.emit('click');
    await vi.advanceTimersByTimeAsync(501);
    const released = popup.destroyed;
    h.tray.emit('click');
    const next = h.win('popup');
    const hidden = next.visible;
    next.emit('ready-to-show');

    // Assert
    expect(initial).toBe(true);
    expect(devToolsVisible).toBe(true);
    expect(bounced).toBe(false);
    expect(reused).toBe(true);
    expect(released).toBe(true);
    expect(next).not.toBe(popup);
    expect(hidden).toBe(false);
    expect(next.webContents.send).toHaveBeenCalledWith(IPC.popupShown);
});

it.each([
    ['top', { y: 40 }, 52],
    ['bottom', {}, 228],
    ['left', { x: 40 }, 228],
    ['right', { width: 1340 }, 228],
] as const)(
    'clamps the popup inside the work area with the taskbar on %s',
    async (edge, area, y) => {
        // Arrange
        const h = await bootWidget();
        Object.assign(h.display.workArea, area);

        // Act
        h.win('popup').emit('ready-to-show');
        const x = { top: 988, bottom: 988, left: 52, right: 928 }[edge];

        // Assert
        expect(h.win('popup').setPosition).toHaveBeenLastCalledWith(x, y, false);
    },
);

it('reuses secondary windows, restores minimized calendars and discards selection on close', async () => {
    // Arrange
    const h = await bootWidget();
    const selection = { day: '2027-01-12' };

    // Act
    await h.call('popup', 'openCalendar', selection);
    const calendar = h.win('calendar');
    calendar.emit('ready-to-show');
    const selectionBefore = await h.call('calendar', 'getCalendarSelection');
    calendar.minimized = true;
    const next = { day: '2027-01-13' };
    await h.call('popup', 'openCalendar', next);
    const restored = calendar.minimized;
    const missing = await h
        .call('popup', 'openCalendar', { ...next, eventId: 'gone' })
        .catch((error: unknown) => error);
    await h.call('calendar', 'closeWindow');

    // Assert
    expect(calendar.maximize).toHaveBeenCalledTimes(1);
    expect(selectionBefore).toEqual(selection);
    expect(restored).toBe(false);
    expect(calendar.webContents.send).toHaveBeenCalledWith(IPC.calendarSelection, next);
    expect(missing).toBeInstanceOf(Error);
    expect(String(missing)).toContain('не найдена');
    expect(await h.call('popup', 'getCalendarSelection')).toBeNull();
});

it.each([
    ['openSettings', 'settings'],
    ['openStats', 'stats'],
    ['openAvailability', 'availability'],
    ['openWelcome', 'welcome'],
] as const)('reuses %s until closed', async (action, route) => {
    // Arrange
    const h = await bootWidget();

    // Act
    await h.call('popup', action);
    const window = h.win(route);
    window.emit('ready-to-show');
    const shown = window.visible;
    await h.call('popup', action);
    const reused = h.win(route);
    await h.call(route, 'closeWindow');
    const closed = window.destroyed;
    await h.call('popup', action);

    // Assert
    expect(shown).toBe(true);
    expect(reused).toBe(window);
    expect(window.focus).toHaveBeenCalled();
    expect(closed).toBe(true);
    expect(h.win(route)).not.toBe(window);
});

it('routes new drafts to the editor only and clears them after entering privacy mode', async () => {
    // Arrange
    const h = await bootWidget();

    // Act
    await h.call('popup', 'openCreateMeeting', { title: 'Original' });
    const editor = h.win('create');
    editor.emit('ready-to-show');
    const popupDraft = await h.call('popup', 'getCreatePrefill');
    const original = await h.call('create', 'getCreatePrefill');
    editor.minimized = true;
    await h.call('popup', 'openCreateMeeting');
    const { minimized } = editor;
    const preserved = await h.call('create', 'getCreatePrefill');
    await h.call('popup', 'openAvailability');
    await h.call('availability', 'openCreateMeeting', { title: 'Updated' });
    await h.call('popup', 'setPrivacyMode', true);
    await h.call('popup', 'openCreateMeeting', { title: 'Hidden' });
    await h.call('popup', 'setPrivacyMode', false);
    const updated = await h.call('create', 'getCreatePrefill');
    editor.close();

    // Assert
    expect(popupDraft).toBeNull();
    expect(original).toMatchObject({ title: 'Original' });
    expect(minimized).toBe(false);
    expect(preserved).toMatchObject({ title: 'Original' });
    expect(editor.webContents.send).toHaveBeenCalledWith(
        IPC.createPrefill,
        expect.objectContaining({ title: 'Updated' }),
    );
    expect(updated).toBeNull();
});

it('ignores a retry from the same build and hands off to a different version', async () => {
    // Arrange
    const h = await bootWidget();
    const popup = h.win('popup');
    popup.hide();

    // Act
    h.app.emit('second-instance', {}, [], '', { attempt: 1, version: h.app.getVersion() });
    const retry = popup.visible;
    h.app.emit('second-instance', {}, [], '', null);
    const shown = popup.visible;
    h.app.emit('second-instance', {}, [], '', { attempt: 1, version: '2.0.0' });
    h.powerMonitor.emit('unlock-screen');
    h.powerMonitor.emit('resume');
    await vi.advanceTimersByTimeAsync(5001);

    // Assert
    expect(retry).toBe(false);
    expect(shown).toBe(true);
    expect(h.app.quit).toHaveBeenCalledTimes(1);
    expect(h.net.request).not.toHaveBeenCalled();
});
