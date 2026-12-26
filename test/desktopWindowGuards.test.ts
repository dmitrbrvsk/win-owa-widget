import { expect, it, vi } from 'vitest';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

const period = { start: '2027-01-12T10:00:00.000Z', end: '2027-01-12T11:00:00.000Z' };

it('ignores untrusted resize messages and rejects untrusted IPC calls', async () => {
    // Arrange
    const h = await bootWidget();
    const popup = h.win('popup');
    popup.webContents.mainFrame.url = 'https://example.org/#/popup';
    popup.setSize.mockClear();

    // Act
    await h.call('popup', 'resizePopup', 310);
    const read = h.call('popup', 'getSnapshot');

    // Assert
    await expect(read).rejects.toThrow('Недопустимый отправитель');
    expect(popup.setSize).not.toHaveBeenCalled();
});

it('ignores missing reminders, invalid heights, bad links and meeting menus outside calendar windows', async () => {
    // Arrange
    const h = await bootWidget();
    const { openExternal } = await import('../src/main/app-actions');
    const { id } = (await h.snap()).events[0];
    await h.call('popup', 'openSettings');
    const { runtime } = await import('../src/main/app-runtime');
    const { appWindows } = await import('../src/main/app-windows');
    appWindows.reminderWindow.close();
    const snooze = vi.spyOn(runtime.reminders, 'snooze');
    const popup = h.win('popup');
    popup.setSize.mockClear();

    // Act
    await h.call('popup', 'snoozeReminder', 10);
    await h.call('popup', 'resizePopup', null);
    await h.call('popup', 'openUrl', null);
    await openExternal('not a link');
    await h.call('settings', 'meetingMenu', id);
    await h.call('settings', 'setPrivacyMode', true);
    await h.call('popup', 'meetingMenu', id);

    // Assert
    expect(snooze).not.toHaveBeenCalled();
    expect(popup.setSize).not.toHaveBeenCalled();
    expect(h.shell.openExternal).not.toHaveBeenCalled();
    for (const result of h.menu.buildFromTemplate.mock.results)
        expect(result.value.popup).not.toHaveBeenCalled();
});

it('closes meetings and resets reminders after a single-calendar identity change', async () => {
    // Arrange
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    const reset = vi.spyOn(runtime.reminders, 'reset');
    await h.call('popup', 'openCreateMeeting', { title: 'Original' });
    const win = h.win('create');

    // Act
    runtime.service.emit('accountChanged');

    // Assert
    expect(reset).toHaveBeenCalledOnce();
    expect(win.destroyed).toBe(true);
});

it('drops the calendar selection when its event disappears on an account change', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const { appWindows } = await import('../src/main/app-windows');
    appWindows.pendingCalendarSelection = { eventId: 'gone' };

    // Act
    runtime.accounts!.emit('accountChanged', 'other');

    // Assert
    expect(appWindows.pendingCalendarSelection).toBeNull();
    expect(h.win('settings').destroyed).toBe(false);
});

it('does not use a conference provider if previous account cleanup is incomplete', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const clean = vi.spyOn(runtime.accounts!, 'finishConferenceCleanup').mockReturnValue(false);
    await h.call('settings', 'openCreateMeeting');

    // Act
    const result = h.call('create', 'conference', { kind: 'get' }, h.account);

    // Assert
    await expect(result).rejects.toThrow('очистить настройки конференции');
    expect(clean).toHaveBeenCalledWith(h.account);
});

it.each(['getAvailability', 'getStatsEvents'] as const)(
    'rejects late %s in privacy mode',
    async (method) => {
        // Arrange
        const h = await online();
        const { runtime } = await import('../src/main/app-runtime');
        const registry = runtime.accounts!;
        const makePrivate = () => runtime.service.setPrivacyMode(true);
        vi.spyOn(registry, 'availability').mockImplementation(async (_calendar, req) => {
            makePrivate();
            return h.client.getAvailability(req.emails, new Date(req.start), new Date(req.end));
        });
        vi.spyOn(registry.primary, 'statsEvents').mockImplementation(async () => {
            makePrivate();
            return [];
        });

        // Act
        const pending = h.call(
            'settings',
            method,
            { ...period, emails: ['person@example.org'] },
            h.account,
        );

        // Assert
        await expect(pending).rejects.toThrow(
            method === 'getAvailability' ? 'Аккаунты изменились' : 'privacy mode changed',
        );
    },
);

it('acknowledges suppressed reminders without publishing their content', async () => {
    // Arrange
    const h = await online();
    const { showReminder } = await import('../src/main/app-reminders');
    const { runtime } = await import('../src/main/app-runtime');
    const event = (await h.snap('settings')).events[0];
    const preferences = runtime.extras.preferences('work');
    vi.spyOn(runtime.extras, 'preferences').mockReturnValue({
        ...preferences,
        profile: 'vacation',
    });
    const acknowledge = vi.fn();

    // Act
    showReminder([event], acknowledge);

    // Assert
    expect(acknowledge).toHaveBeenCalledWith([event]);
    expect(h.notifications.showToast).not.toHaveBeenCalled();
});

it('acknowledges only still-present events when a toast appears after an account change', async () => {
    // Arrange
    const h = await online();
    await h.save({ reminderStyle: 'system' });
    const { showReminder } = await import('../src/main/app-reminders');
    const { runtime } = await import('../src/main/app-runtime');
    const event = (await h.snap('settings')).events[0];
    const acknowledge = vi.fn();

    // Act
    showReminder([event, { ...event, id: 'obsolete' }], acknowledge);
    runtime.accounts!.revision += 1;
    h.notifications.showToast.mock.lastCall?.[1].onShown?.();

    // Assert
    expect(acknowledge).toHaveBeenCalledWith([event]);
});

it('reports connection settings after changing the calendar facade', async () => {
    // Arrange
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    const previous = runtime.service.settings;

    // Act
    runtime.service.settings = { ...previous, language: 'ru' };
    const { settings } = await h.snap();

    // Assert
    expect(settings.language).toBe('ru');
    expect(settings.account).toEqual(previous.account);
});

it('parents the installation prompt to the requesting window and honors cancellation', async () => {
    // Arrange
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    vi.spyOn(runtime.appUpdates, 'ready').mockReturnValue(true);
    const install = vi.spyOn(runtime.appUpdates, 'install');

    // Act
    await h.call('popup', 'installUpdate', '1.15.0');

    // Assert
    expect(h.prompt).toHaveBeenCalledWith(h.win('popup'), expect.objectContaining({ cancelId: 0 }));
    expect(install).not.toHaveBeenCalled();
});

it('names the selected Exchange account when confirming focus blocks', async () => {
    // Arrange
    const h = await online();
    const block = { start: '2027-01-14T06:00:00Z', end: '2027-01-14T06:30:00Z' };
    h.prompt.mockClear().mockResolvedValueOnce({ response: 0 });

    // Act
    const result = await h.call('settings', 'reserveFocusPlan', { slots: [block] }, h.account);

    // Assert
    expect(result).toMatchObject({ status: 'cancelled' });
    expect(JSON.stringify(h.prompt.mock.calls)).toContain('Work');
});

it('shows the installation prompt without a parent when the sender closes during the check', async () => {
    // Arrange
    const h = await bootWidget();
    await h.call('popup', 'openSettings');
    const { runtime } = await import('../src/main/app-runtime');
    const settings = h.win('settings');
    vi.spyOn(runtime.appUpdates, 'ready').mockImplementation(() => {
        settings.close();
        return true;
    });
    const install = vi.spyOn(runtime.appUpdates, 'install');

    // Act
    await h.call('settings', 'installUpdate', '1.15.0');

    // Assert
    expect(h.prompt).toHaveBeenCalledWith(expect.objectContaining({ cancelId: 0 }));
    expect(install).not.toHaveBeenCalled();
});
