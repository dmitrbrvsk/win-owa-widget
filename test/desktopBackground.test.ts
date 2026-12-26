import { afterEach, expect, it, vi } from 'vitest';

import type * as Store from '../src/main/store';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

afterEach(() => vi.doUnmock('../src/main/store'));

it('skips the welcome tour when an existing installation needs connection setup', async () => {
    // Arrange
    vi.doMock('../src/main/store', async (load) => ({
        ...(await load<typeof Store>()),
        isFirstRun: () => false,
    }));

    // Act
    const h = await bootWidget(false);

    // Assert
    expect(h.win('settings')).toBeDefined();
    expect(() => h.win('welcome')).toThrow('Missing window');
});

it.each([true, false])(
    'prevents a running app from switching its update installer (demo=%s)',
    async (demo) => {
        // Arrange
        const h = await bootWidget(demo);
        const { configureUpdateDemo } = await import('../src/main');
        const config = { version: '1.2.3', installer: vi.fn() };

        // Act
        const configure = () => configureUpdateDemo(config);

        // Assert
        expect(h.app.isReady()).toBe(true);
        expect(configure).toThrow('before app.ready');
        expect(config.installer).not.toHaveBeenCalled();
    },
);

it('prevents an old attendance notification from opening a meeting in privacy mode', async () => {
    // Arrange
    const h = await online('ru');
    const { runtime } = await import('../src/main/app-runtime');
    const meeting = {
        ...h.events[2],
        id: 'hosted',
        isOrganizer: true,
        start: new Date(Date.now() + 1_800_000).toISOString(),
        end: new Date(Date.now() + 3_600_000).toISOString(),
    };
    await h.sync([meeting]);
    const extras = runtime.extras.get('owner', 'hosted');
    vi.spyOn(runtime.extras, 'get').mockReturnValue({ ...extras, trackReplies: [] });
    h.client.fetchDetails.mockResolvedValue({
        attendees: [{ name: 'Guest', kind: 'required', response: 'notResponded' }],
    });
    h.notifications.showToast.mockClear();
    await vi.advanceTimersByTimeAsync(30_000);
    const action = h.notifications.showToast.mock.lastCall?.[1].onClick;

    // Act
    await h.call('settings', 'setPrivacyMode', true);
    action?.();
    const another = { ...meeting, id: 'second' };
    await h.sync([another]);
    h.client.fetchDetails.mockClear();
    await vi.advanceTimersByTimeAsync(30_000);

    // Assert
    expect(action).toBeDefined();
    expect(h.client.fetchDetails).not.toHaveBeenCalled();
    expect(
        h.windows.some((w) => w.visible && w.webContents.mainFrame.url.endsWith('#/popup')),
    ).toBe(false);
});

it('excludes closed windows from snapshot delivery', async () => {
    // Arrange
    const h = await bootWidget();
    const { BrowserWindow } = await import('electron');
    const { broadcast } = await import('../src/main/broadcast');
    await h.call('popup', 'openSettings');
    const old = h.win('settings');
    const windows = BrowserWindow.getAllWindows();
    old.close();
    old.webContents.send.mockClear();
    const live = h.win('popup');
    live.webContents.send.mockClear();
    vi.spyOn(BrowserWindow, 'getAllWindows').mockReturnValueOnce(windows);

    // Act
    broadcast();

    // Assert
    expect(live.webContents.send).toHaveBeenCalled();
    expect(old.webContents.send).not.toHaveBeenCalled();
});

it('shows a generic conference host in the tray and ignores updates after teardown', async () => {
    // Arrange
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    const { updateTrayMenu } = await import('../src/main/tray-menu');
    runtime.service.events = [
        {
            ...runtime.service.events[0],
            platform: 'generic',
            joinUrl: 'https://meet.example.org/room',
            isAllDay: false,
            isCancelled: false,
            responseType: 'accepted',
            start: new Date(Date.now() + 60_000).toISOString(),
            end: new Date(Date.now() + 3_600_000).toISOString(),
        },
    ];
    h.tray.setContextMenu.mockClear();

    // Act
    updateTrayMenu();
    const entries = h.menu.buildFromTemplate.mock.lastCall![0];
    const { tray } = runtime;
    runtime.tray = undefined;
    updateTrayMenu();
    runtime.tray = tray;

    // Assert
    expect(entries.some((item) => item.label?.includes('meet.example.org'))).toBe(true);
    expect(h.tray.setContextMenu).toHaveBeenCalledOnce();
});

it('recreates a destroyed mini window and preserves the preference on quit', async () => {
    // Arrange
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    const { refreshMini } = await import('../src/main/mini-window');
    const owner = (await h.snap()).participantGroups.account;
    await h.call('popup', 'saveExtraPreferences', owner, { mini: true });
    const old = h.win('mini');
    const persist = vi.spyOn(runtime.extras, 'setPreferences');

    // Act
    refreshMini();
    old.destroyed = true;
    refreshMini();
    const fresh = h.win('mini');
    h.app.emit('before-quit');
    fresh.close();

    // Assert
    expect(fresh).not.toBe(old);
    expect(persist).not.toHaveBeenCalled();
});

it('removes titles from change history in private mode and bounds the notification cache', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const { notifyChanges, toldChanges, openMeeting } =
        await import('../src/main/event-notifications');
    const { events } = await h.snap('settings');
    const record = vi.spyOn(runtime.extras, 'record');
    for (let i = 0; i < 1001; i++) toldChanges.add(String(i));

    // Act
    notifyChanges([]);
    openMeeting();
    notifyChanges([{ kind: 'invited', event: events[0] }]);
    const remaining = toldChanges.size;
    await h.call('settings', 'setPrivacyMode', true);
    notifyChanges([{ kind: 'cancelled', event: events[0] }]);

    // Assert
    expect(remaining).toBe(1);
    expect(record.mock.lastCall?.[1][0].title).toBe('');
});

it('falls back to a reminder window if a system toast cannot be displayed', async () => {
    // Arrange
    const h = await online();
    await h.save({ reminderStyle: 'system' });
    const { showReminder } = await import('../src/main/app-reminders');
    const { runtime } = await import('../src/main/app-runtime');
    const { appWindows } = await import('../src/main/app-windows');
    h.notifications.showToast.mockReturnValue(false);
    const event = (await h.snap('settings')).events[0];

    // Act
    showReminder([event], vi.fn());

    // Assert
    expect(runtime.activeReminderToast).toBeUndefined();
    expect(appWindows.reminderWindow.events).toEqual([event]);
});

it('uses the server address as a fallback when a removed profile has no label or login', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const registry = runtime.accounts!;
    const profile = registry.profile(h.account);
    vi.spyOn(registry, 'profile').mockReturnValueOnce({ ...profile, label: '' });
    h.prompt.mockResolvedValueOnce({ response: 0 });

    // Act
    await h.call('settings', 'removeAccount', h.account);

    // Assert
    expect(JSON.stringify(h.prompt.mock.lastCall?.[1])).toContain('work.example.org');
    expect(registry.has(h.account)).toBe(true);
});

it('prompts without a parent when the settings renderer closes during a sign-in retry', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const service = runtime.accounts!.primary;
    vi.spyOn(service, 'serverChangeOf').mockReturnValue(null);
    const decisions: boolean[] = [];
    vi.spyOn(service, 'applySettings').mockImplementation(async (_input, confirm) => {
        h.win('settings').close();
        decisions.push(await confirm!());
        return { passwordRemoved: false };
    });
    vi.spyOn(service, 'testConnection').mockImplementation(async (_input, _progress, confirm) => {
        h.win('settings').close();
        decisions.push(await confirm!());
        return { ok: false, message: 'cancelled' };
    });
    h.prompt.mockClear().mockResolvedValue({ response: 0 });

    // Act
    await h.call('settings', 'saveSettings', {}, h.account);
    const { openSettings } = await import('../src/main/widget-windows');
    openSettings();
    await h.call('settings', 'testConnection', {}, h.account);

    // Assert
    expect(decisions).toEqual([false, false]);
    expect(h.prompt.mock.calls.map((args) => args.length)).toEqual([1, 1]);
});
