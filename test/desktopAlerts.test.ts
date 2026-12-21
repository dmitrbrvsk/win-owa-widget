import { expect, it, vi } from 'vitest';

import { IPC } from '../src/shared/types';

import { online } from './onlineWidget';

async function invite() {
    const h = await online();
    const invitation = { ...h.events[3], responseType: 'notResponded' as const };
    await h.sync([h.events[2], invitation]);
    const actions = h.notifications.showToast.mock.calls[0][1];
    return { ...h, actions, invitation };
}
it('accepts a new invitation using its original Exchange identifier', async () => {
    // Arrange
    const h = await invite();

    // Act
    h.actions.onAction?.('accept');
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(h.client.respond.mock.calls[0].slice(0, 3)).toEqual([
        h.invitation.id,
        h.invitation.changeKey,
        'accept',
    ]);
    expect(h.notifications.showToast).toHaveBeenCalledTimes(2);
    expect(h.notifications.showToast.mock.calls[1][2]).toMatchObject({ silent: true });
});

it.each([true, false])('handles failed acceptance with privacy %s', async (privacy) => {
    // Arrange
    const h = await invite();
    h.client.respond.mockRejectedValue(new Error('Exchange unavailable'));
    await h.call('settings', 'setPrivacyMode', privacy);

    // Act
    h.actions.onAction?.('accept');
    await vi.advanceTimersByTimeAsync(0);
    const [notice, actions] = h.notifications.showToast.mock.calls.at(-1)!;
    actions.onClick?.();
    h.ready();

    // Assert
    expect(notice.body).toBe(privacy ? '' : 'Error: Exchange unavailable');
    expect(h.win('popup').visible).toBe(true);
});

it('opens a scoped invitation after the popup has finished loading', async () => {
    // Arrange
    const h = await invite();
    const event = (await h.snap('settings')).events.find((e) => e.title === h.invitation.title)!;

    // Act
    h.actions.onClick?.();
    h.ready();

    // Assert
    expect(h.win('popup').webContents.send).toHaveBeenCalledWith(IPC.openEvent, event.id);
    expect(event.accountId).toBe(h.account);
});

it('deduplicates a repeated move and separately notifies about cancellation', async () => {
    // Arrange
    const h = await online();
    const moved = { ...h.events[2], end: h.events[3].end };

    // Act
    await h.sync([moved]);
    await h.sync([h.events[2]]);
    await h.sync([moved]);
    await h.sync([{ ...moved, isCancelled: true }]);

    // Assert
    expect(h.notifications.showToast.mock.calls.map(([notice]) => notice.title)).toEqual([
        'Meeting rescheduled',
        'Meeting rescheduled',
        'Meeting cancelled',
    ]);
});

it('suppresses change notifications when disabled in the active profile', async () => {
    // Arrange
    const h = await online();
    await h.save({ notifyChanges: false });

    // Act
    await h.sync([{ ...h.events[2], isCancelled: true }]);

    // Assert
    expect(h.notifications.showToast).not.toHaveBeenCalled();
    expect((await h.snap('settings')).events[0].isCancelled).toBe(true);
});

async function reminder(system = true) {
    const h = await online();
    await h.sync([h.events[4]]);
    await h.save({ reminderStyle: system ? 'system' : 'window' });
    const soon = { ...h.events[3], start: new Date(Date.now() + 90_000).toISOString() };
    await h.sync([h.events[4], soon]);
    await vi.advanceTimersByTimeAsync(45_000);
    return { ...h, soon, actions: h.notifications.showToast.mock.calls.at(-1)?.[1] };
}
it('shows the native reminder once and ignores callbacks after join', async () => {
    // Arrange
    const h = await reminder();
    const actions = h.actions!;

    // Act
    actions.onShown?.();
    actions.onAction?.('join');
    actions.onFailed?.();
    actions.onClick?.();
    actions.onAction?.('join');
    actions.onShown?.();
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(h.shell.openExternal).toHaveBeenCalledExactlyOnceWith(h.soon.joinUrl);
    expect(await h.call('settings', 'getReminder')).toBeNull();
});

it('opens the event instead of following a changed join URL', async () => {
    // Arrange
    const h = await reminder();
    const actions = h.actions!;
    await h.sync([h.events[2], { ...h.soon, joinUrl: h.events[4].joinUrl }]);

    // Act
    actions.onAction?.('join');
    h.ready();

    // Assert
    expect(h.shell.openExternal).not.toHaveBeenCalled();
    expect(h.win('popup').webContents.send).toHaveBeenCalledWith(IPC.openEvent, expect.any(String));
});

it.each(['open', 'body'])('opens a popup using the reminder %s', async (action) => {
    // Arrange
    const h = await reminder();

    // Act
    if (action === 'open') h.actions!.onAction?.('open');
    else h.actions!.onClick?.();
    h.ready();

    // Assert
    expect(h.win('popup').visible).toBe(true);
    expect(h.shell.openExternal).not.toHaveBeenCalled();
});

it.each([true, false])(
    'displays and snoozes the reminder window after native fallback %s',
    async (system) => {
        // Arrange
        const h = await reminder(system);

        // Act
        if (system) h.actions!.onFailed?.();
        const win = h.win('reminder');
        win.emit('ready-to-show');
        const payload = await h.call('reminder', 'getReminder');
        await h.call('reminder', 'resizePopup', 320);
        await h.call('reminder', 'snoozeReminder', 5);

        // Assert
        expect(payload).toMatchObject({ events: [{ title: h.soon.title }] });
        expect(win.destroyed).toBe(true);
        expect(win.webContents.send).toHaveBeenCalledWith(IPC.reminder, payload);
    },
);

it('snoozes a toast without opening a new window', async () => {
    // Arrange
    const h = await reminder();

    // Act
    h.actions!.onShown?.();
    h.actions!.onAction?.('snooze', 5);
    await vi.advanceTimersByTimeAsync(10_000);

    // Assert
    expect(h.notifications.showToast).toHaveBeenCalledOnce();
    expect(await h.call('settings', 'getReminder')).toBeNull();
});
