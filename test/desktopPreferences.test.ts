import { expect, it, vi } from 'vitest';

import { bootWidget } from './widgetRuntime';

it('requires the native welcome window to enable preferences and opens settings after setup', async () => {
    // Arrange
    const h = await bootWidget(false);
    const welcome = h.win('welcome');

    // Act
    await h.call('welcome', 'openSettings');
    await h.call('welcome', 'openPrivacyPolicy');
    const invalid = await h
        .call('welcome', 'finishWelcome', true, { launchAtLogin: 1, checkUpdates: false })
        .catch((error: unknown) => error);
    await h.call('welcome', 'finishWelcome', true, { launchAtLogin: true, checkUpdates: true });
    const cancelled = welcome.destroyed;
    h.prompt.mockResolvedValueOnce({ response: 1 });
    await h.call('welcome', 'finishWelcome', true, { launchAtLogin: true, checkUpdates: true });
    const preferences = (await h.snap('settings')).settings;
    await h.call('settings', 'setUpdateNotifications', false);
    const updates = (await h.snap('settings')).updateNotice?.enabled;
    h.win('settings').close();

    // Assert
    expect(welcome.focus).toHaveBeenCalled();
    expect(h.shell.openExternal).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('PRIVACY.en.md'),
    );
    expect(invalid).toBeInstanceOf(Error);
    expect(String(invalid)).toContain('choices');
    expect(cancelled).toBe(false);
    expect(welcome.destroyed).toBe(true);
    expect(preferences).toMatchObject({
        launchAtLogin: true,
        welcomeDone: true,
    });
    expect(updates).toBe(false);
    expect(h.win('popup')).toBeDefined();
});

it('shares only visible calendar data with renderers while privacy is enabled', async () => {
    // Arrange
    const h = await bootWidget();
    const { events, participantGroups } = await h.snap();
    const { id } = events[0];
    await h.call('popup', 'setNote', id, 'Private');

    // Act
    await h.call('popup', 'setPrivacyMode', true);
    const view = await h.snap();
    const note = await h.call('popup', 'getNote', id);
    const details = await h.call('popup', 'getDetails', id);
    const attendees = await h.call('popup', 'getAttendeesForSearch', id);
    const frequent = await h.call('popup', 'getFrequent');
    const templates = await h
        .call('popup', 'getMeetingTemplates', participantGroups.account)
        .catch((error: unknown) => error);
    const availability = await h
        .call('popup', 'getAvailability', {})
        .catch((error: unknown) => error);
    const stats = await h.call('popup', 'getStatsEvents', {}).catch((error: unknown) => error);
    await h.call('popup', 'setPrivacyMode', false);

    // Assert
    expect(view.events.every((e) => !e.joinUrl && !e.organizer)).toBe(true);
    expect(view.noteIds).toEqual([]);
    expect(note).toBe('');
    expect(details).toEqual({ attendees: [] });
    expect(attendees).toEqual([]);
    expect(frequent).toEqual({ people: [], places: [] });
    expect(templates).toBeInstanceOf(Error);
    expect(String(templates)).toContain('privacy');
    expect(availability).toBeInstanceOf(Error);
    expect(String(availability)).toContain('privacy');
    expect(stats).toBeInstanceOf(Error);
    expect(String(stats)).toContain('privacy');
    expect(await h.call('popup', 'getNote', id)).toBe('Private');
});

it('rejects preference changes from the wrong renderer and limits repeated update prompts', async () => {
    // Arrange
    const h = await bootWidget();

    // Act
    const welcome = await h.call('popup', 'finishWelcome', false).catch((error: unknown) => error);
    const policy = await h.call('popup', 'openPrivacyPolicy').catch((error: unknown) => error);
    const preference = await h
        .call('popup', 'setUpdateNotifications', true)
        .catch((error: unknown) => error);
    await h.call('popup', 'openSettings');
    const limited = await h
        .call('settings', 'setUpdateNotifications', 'true')
        .catch((error: unknown) => error);
    await h.call('settings', 'setUpdateNotifications', true);
    await h.call('settings', 'setUpdateNotifications', true);
    await h.call('settings', 'setUpdateNotifications', true);
    const throttled = await h
        .call('settings', 'setUpdateNotifications', true)
        .catch((error: unknown) => error);
    const countBeforeReset = h.prompt.mock.calls.length;
    await vi.advanceTimersByTimeAsync(61_000);
    await h.call('settings', 'setUpdateNotifications', true);

    // Assert
    expect(welcome).toBeInstanceOf(Error);
    expect(String(welcome)).toContain('window');
    expect(policy).toBeInstanceOf(Error);
    expect(String(policy)).toContain('window');
    expect(preference).toBeInstanceOf(Error);
    expect(String(preference)).toContain('настроек');
    expect(limited).toBeInstanceOf(Error);
    expect(String(limited)).toContain('preference');
    expect(throttled).toBeInstanceOf(Error);
    expect(String(throttled)).toContain('позже');
    expect(countBeforeReset).toBe(3);
    expect(h.prompt).toHaveBeenCalledTimes(4);
});
