import { expect, it, vi } from 'vitest';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

const editors = [
    ['create', 'openCreateMeeting'],
    ['settings', 'openSettings'],
    ['calendar', 'openCalendar'],
] as const;

/** What Chromium emits when a page holds back its unload and the window is being closed. */
function closeHeld(win: Awaited<ReturnType<typeof bootWidget>>['windows'][number]) {
    const event = { preventDefault: vi.fn() };
    win.webContents.emit('will-prevent-unload', event);
    return event;
}

it.each(editors)('closes a %s window with unsaved input only if told to', async (route, open) => {
    // Arrange
    const h = await bootWidget();
    const { dialog } = await import('electron');
    await h.call('popup', open);
    const ask = vi.spyOn(dialog, 'showMessageBoxSync');
    ask.mockReturnValueOnce(0).mockReturnValueOnce(1);

    // Act
    const kept = closeHeld(h.win(route));
    const discarded = closeHeld(h.win(route));

    // Assert
    expect(ask).toHaveBeenCalledWith(
        h.win(route),
        expect.objectContaining({ defaultId: 0, cancelId: 0 }),
    );
    expect(kept.preventDefault).not.toHaveBeenCalled();
    expect(discarded.preventDefault).toHaveBeenCalledOnce();
});

it('keeps running when a quit is refused to keep the input', async () => {
    // Arrange
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    await h.call('popup', 'openCreateMeeting');
    h.app.emit('before-quit');

    // Act
    closeHeld(h.win('create'));

    // Assert
    expect(runtime.quitting).toBe(false);
});

it('can open another account draft after the person kept the current one', async () => {
    // Arrange
    const h = await online();
    const { openCreateMeeting } = await import('../src/main/widget-windows');
    const { appWindows } = await import('../src/main/app-windows');
    await h.call('settings', 'openCreateMeeting');
    const win = h.win('create');
    win.close = vi.fn(); // a page with unsaved input does not close by itself
    openCreateMeeting({ title: 'Other' }, 'other-account');

    // Act
    closeHeld(win);

    // Assert
    expect(appWindows.closingEditor).toBeUndefined();
});

it('discards the draft of a former identity without asking', async () => {
    // Arrange
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    await h.call('popup', 'openCreateMeeting');
    const win = h.win('create');
    win.close = vi.fn();

    // Act
    runtime.service.emit('accountChanged');

    // Assert
    expect(win.destroyed).toBe(true);
});

it('keeps a popup with typed text quietly, and asks about it only on quit', async () => {
    // Arrange
    const h = await bootWidget();
    const { dialog } = await import('electron');
    const { showPopup } = await import('../src/main/popup-window');
    const ask = vi.spyOn(dialog, 'showMessageBoxSync').mockReturnValue(1);
    showPopup();

    // Act
    const released = closeHeld(h.win('popup'));
    h.app.emit('before-quit');
    const quit = closeHeld(h.win('popup'));

    // Assert
    expect(released.preventDefault).not.toHaveBeenCalled();
    expect(quit.preventDefault).toHaveBeenCalledOnce();
    expect(ask).toHaveBeenCalledOnce();
});
