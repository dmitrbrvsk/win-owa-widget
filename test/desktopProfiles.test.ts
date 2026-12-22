import { expect, it, vi } from 'vitest';

import { IPC } from '../src/shared/types';

import { online } from './onlineWidget';

it.each(['en', 'ru'])(
    'declines native MCP access for the selected calendar in %s',
    async (locale) => {
        // Arrange
        const h = await online(locale);
        h.prompt.mockResolvedValue({ response: 0 });
        const before = await h.call('settings', 'getMcpState');

        // Act
        const denied = await h.call('settings', 'setMcpAccess', {
            enabled: true,
            allowTitles: true,
            allowCreate: true,
        });
        const restricted = await h.call('settings', 'setMcpAccess', {
            enabled: true,
            allowTitles: false,
        });

        // Assert
        expect(before).toMatchObject({ running: false, configuration: '' });
        expect(denied).toEqual(before);
        expect(restricted).toEqual(before);
        expect(h.prompt.mock.calls.at(-1)?.at(-1)).toMatchObject({ defaultId: 0, cancelId: 0 });
    },
);

it('propagates connection progress and keeps the selected account', async () => {
    // Arrange
    const h = await online();
    const { settings } = await h.snap('settings');

    // Act
    const result = await h.call('settings', 'testConnection', { settings }, h.account);

    // Assert
    expect(result).toMatchObject({ ok: true });
    expect(h.win('settings').webContents.send).toHaveBeenCalledWith(
        IPC.connectionProgress,
        expect.anything(),
    );
    expect(h.net.request).not.toHaveBeenCalled();
});

it('rejects requests tagged with another source before contacting Exchange', async () => {
    // Arrange
    const h = await online();
    const { settings } = await h.snap('settings');
    h.client.fetchCalendarView.mockClear();

    // Act
    const stale = await Promise.allSettled(
        ['testConnection', 'saveSettings'].map((key) =>
            h.call('settings', key as 'testConnection' | 'saveSettings', { settings }, 'old'),
        ),
    );

    // Assert
    expect(stale.map((x) => x.status)).toEqual(['rejected', 'rejected']);
    expect(h.client.fetchCalendarView).not.toHaveBeenCalled();
});

it('removes active reminders when the selected user switches to quiet mode', async () => {
    // Arrange
    const h = await online();
    await h.save({ reminderStyle: 'system' });
    const { participantGroups } = await h.snap('settings');
    await vi.advanceTimersByTimeAsync(15_000);

    // Act
    await h.call('settings', 'saveExtraPreferences', participantGroups.account, {
        profile: 'quiet',
    });

    // Assert
    expect(h.notifications.closeAccountToasts).toHaveBeenCalledWith(h.account);
    expect(h.notifications.closeReminderToast).toHaveBeenCalledOnce();
});

it('resynchronizes after unlock and after the resume grace period', async () => {
    // Arrange
    const h = await online();
    h.client.fetchCalendarView.mockClear();

    // Act
    h.powerMonitor.emit('unlock-screen');
    await vi.advanceTimersByTimeAsync(0);
    h.powerMonitor.emit('resume');
    await vi.advanceTimersByTimeAsync(4999);
    const before = h.client.fetchCalendarView.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1);

    // Assert
    expect(before).toBe(1);
    expect(h.client.fetchCalendarView).toHaveBeenCalledTimes(2);
});

it('reads details and clears cached meetings without retaining a stale list', async () => {
    // Arrange
    const h = await online();
    const event = (await h.snap('settings')).events[0];
    h.client.fetchCalendarView.mockResolvedValue([]);

    // Act
    const details = await h.call('settings', 'getDetails', event.id);
    await h.call('settings', 'clearCache');
    await vi.advanceTimersByTimeAsync(0);
    const after = await h.snap('settings');

    // Assert
    expect(details).toMatchObject({ bodyText: 'https://example.org/info' });
    expect(after.events).toEqual([]);
    expect(after.sync.phase).toBe('ok');
});

it.each(['ru', 'en'])(
    'names the calendar in a declined invitation confirmation in %s',
    async (locale) => {
        // Arrange
        const h = await online(locale);
        await h.call('settings', 'openCreateMeeting');
        h.prompt.mockResolvedValue({ response: 0 });
        const draft = {
            start: '2027-01-12T10:00:00.000Z',
            end: '2027-01-12T11:00:00.000Z',
            title: 'Review',
            location: 'Room',
            body: 'Agenda',
            requiredAttendees: ['guest@example.org'],
            optionalAttendees: [],
            recurrence: { kind: 'none' },
        };

        // Act
        const result = await h.call('create', 'createMeeting', draft);

        // Assert
        expect(result).toEqual({ status: 'cancelled' });
        expect(h.prompt.mock.calls.at(-1)?.at(-1)).toHaveProperty(
            'detail',
            expect.stringContaining('Work'),
        );
    },
);

it('opens a diagnostic log via the shell and quits on request', async () => {
    // Arrange
    const h = await online();

    // Act
    await h.call('settings', 'openLog');
    await h.call('settings', 'quit');

    // Assert
    expect(h.shell.showItemInFolder).toHaveBeenCalledOnce();
    expect(h.app.quit).toHaveBeenCalledOnce();
});
