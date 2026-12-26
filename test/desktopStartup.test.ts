import { afterEach, expect, it, vi } from 'vitest';

import type * as Instance from '../src/main/single-instance';
import { type smoke as runSmoke } from '../src/main/smoke';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

afterEach(() => {
    vi.doUnmock('../src/main/single-instance');
    vi.doUnmock('../src/main/smoke');
});

it.each(['same', 'busy'])('exits without initializing the tray if the lock is %s', async (lock) => {
    // Arrange
    vi.doMock('../src/main/single-instance', async (importOriginal) => ({
        ...(await importOriginal<typeof Instance>()),
        acquireSingleInstance: async () => lock,
    }));

    // Act
    const h = await bootWidget();
    const { dialog } = await import('electron');

    // Assert
    expect(h.app.exit).toHaveBeenCalledWith(0);
    expect(h.tray.setContextMenu).not.toHaveBeenCalled();
    expect(vi.mocked(dialog).showMessageBoxSync.mock.calls).toHaveLength(lock === 'busy' ? 1 : 0);
});

it('passes live window handles to the screenshot runner after startup', async () => {
    // Arrange
    const smoke = vi.fn<typeof runSmoke>();
    vi.doMock('../src/main/smoke', () => ({ smoke }));
    const h = await bootWidget(true, 'en', undefined, 'screens');

    // Act
    await vi.advanceTimersByTimeAsync(1500);
    const [output, hooks] = smoke.mock.calls[0];
    hooks.showPopup();
    hooks.openSettings();
    hooks.openAvailability();
    hooks.openStats();
    hooks.openCreateMeeting();
    hooks.openCalendar({ day: '2027-01-11' });

    // Assert
    expect(output).toBe('screens');
    expect(hooks.lastTooltip()).toBe(h.tray.setToolTip.mock.lastCall?.[0]);
    expect(hooks.popup()).toBe(h.win('popup'));
    expect(hooks.settingsWin()).toBe(h.win('settings'));
    expect(hooks.createWin()).toBe(h.win('create'));
    expect(hooks.availabilityWin()).toBe(h.win('availability'));
    expect(hooks.statsWin()).toBe(h.win('stats'));
    expect(hooks.calendarWin()).toBe(h.win('calendar'));
});

it('logs unhandled errors and keeps running with all windows closed', async () => {
    // Arrange
    const h = await bootWidget();
    const { log } = await import('../src/main/log');
    const report = vi.spyOn(log, 'error').mockImplementation(() => {});

    // Act
    h.processEvents.emit('uncaughtException', new Error('unexpected'));
    h.processEvents.emit('uncaughtException', { message: 'no stack' });
    h.processEvents.emit('unhandledRejection', new Error('rejected'));
    h.app.emit('window-all-closed');

    // Assert
    expect(report).toHaveBeenCalledTimes(3);
    expect(report).toHaveBeenCalledWith(expect.stringContaining('unhandled rejection'));
    expect(h.app.quit).not.toHaveBeenCalled();
});

it('notifies organizers about missing replies and opens the meeting from the toast', async () => {
    // Arrange
    const h = await online();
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

    // Act
    await vi.advanceTimersByTimeAsync(30_000);
    const toast = h.notifications.showToast.mock.calls.find(
        ([, actions]) => actions.onClick && actions.onAction,
    );
    toast?.[1].onClick?.();

    // Assert
    expect(h.client.fetchDetails).toHaveBeenCalled();
    expect(toast?.[0]).toMatchObject({ title: meeting.title });
    expect(h.win('popup').visible).toBe(true);
});

it('stops animating a destroyed tray and respects reduced motion', async () => {
    // Arrange
    const h = await bootWidget();
    const { systemPreferences } = await import('electron');
    const { trayPulse, refreshTray } = await import('../src/main/tray-icon');
    const { runtime } = await import('../src/main/app-runtime');
    const settings = vi.spyOn(systemPreferences, 'getAnimationSettings');
    const disabled = trayPulse.start(Date.now() + 3000);
    settings.mockReturnValue({
        prefersReducedMotion: false,
        shouldRenderRichAnimation: true,
        scrollAnimationsEnabledBySystem: true,
        prefersAnimatedImagesStartPaused: false,
    });
    runtime.service.events = [
        {
            ...runtime.service.events[0],
            isAllDay: false,
            isCancelled: false,
            responseType: 'accepted',
            start: new Date(Date.now() + 55_000).toISOString(),
            end: new Date(Date.now() + 3_600_000).toISOString(),
        },
    ];

    // Act
    refreshTray();
    h.tray.setImage.mockClear();
    await vi.advanceTimersByTimeAsync(1400);
    const active = h.tray.setImage.mock.calls.length;
    vi.spyOn(h.tray, 'isDestroyed').mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(700);
    refreshTray();
    settings.mockImplementation(() => {
        throw new Error('Unsupported');
    });
    const fallback = trayPulse.start(Date.now() + 1000);

    // Assert
    expect(disabled).toBe(false);
    expect(active).toBe(2);
    expect(h.tray.setImage).toHaveBeenCalledTimes(active);
    expect(fallback).toBe(true);
});
