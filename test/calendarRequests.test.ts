import { expect, it, vi } from 'vitest';

import { AttendeeSearch } from '../src/main/attendee-search';
import { combinedAvailability } from '../src/main/calendar-availability';
import { OwaError } from '../src/main/owa/errors';

import { address, event, remote, setup } from './calendarFixture';

const period = { start: event.start, end: event.end };
it('loads the attendee list once per version and discards it on clear', async () => {
    // Arrange
    const { service } = setup();
    await service.syncNow();

    // Act
    const original = await service.attendeesForSearch(event.id);
    const stored = await service.attendeesForSearch(event.id);
    await service.clearCache();
    await vi.advanceTimersByTimeAsync(0);
    await service.attendeesForSearch(event.id);

    // Assert
    expect(original[0].email).toBe(address);
    expect(stored).toEqual(original);
    expect(remote.fetchDetails).toHaveBeenCalledTimes(2);
});

it('does not cache unversioned results and refreshes changed keys', async () => {
    // Arrange
    const search = new AttendeeSearch();
    const fetch = vi.fn(async () => ({ attendees: [] }));

    // Act
    await search.load(event, fetch);
    await search.load({ ...event, changeKey: 'next' }, fetch);
    await search.load({ ...event, changeKey: 'next' }, fetch);
    await search.load({ ...event, changeKey: undefined }, fetch);
    await search.load({ ...event, changeKey: undefined }, fetch);

    // Assert
    expect(fetch).toHaveBeenCalledTimes(4);
});

it('evicts the oldest attendee result after 200 meetings', async () => {
    // Arrange
    const search = new AttendeeSearch();
    const fetch = vi.fn(async () => ({ attendees: [] }));
    const items = Array.from({ length: 201 }, (_, i) => ({ ...event, id: String(i) }));
    await Promise.all(items.map((item) => search.load(item, fetch)));
    fetch.mockClear();

    // Act
    await search.load(items[200], fetch);
    await search.load(items[0], fetch);

    // Assert
    expect(fetch).toHaveBeenCalledOnce();
});

it('loads organization, profile and statistics without replacing synced meetings', async () => {
    // Arrange
    const { service } = setup();
    await service.syncNow();
    remote.fetchCalendarView.mockResolvedValue([]);
    remote.organizationHierarchy.mockResolvedValue({ inDirectory: true });
    remote.personProfile.mockResolvedValue({ email: address });

    // Act
    const org = await service.organizationHierarchy(address);
    const profile = await service.personProfile(address);
    const stats = await service.statsEvents(period);

    // Assert
    expect(org?.inDirectory).toBe(true);
    expect(profile?.email).toBe(address);
    expect(stats).toEqual([]);
    expect(service.events).toEqual([event]);
    expect(remote.fetchCalendarView).toHaveBeenLastCalledWith(
        new Date(event.start),
        new Date(event.end),
    );
});

it('saves an interval change without resetting the calendar', async () => {
    // Arrange
    const { service, profile } = setup();
    await service.syncNow();
    const settings = { ...service.settings, syncIntervalMinutes: 15 };

    // Act
    const result = await service.applySettings({ settings });

    // Assert
    expect(result.passwordRemoved).toBe(false);
    expect(service.settings.syncIntervalMinutes).toBe(15);
    expect(profile.clearCache).not.toHaveBeenCalled();
    expect(service.events).toEqual([event]);
});

it('refuses a manual password for a Windows profile', async () => {
    // Arrange
    const { service, profile } = setup();

    // Act
    const result = service.applySettings({ settings: service.settings, password: 'fixture' });

    // Assert
    await expect(result).rejects.toThrow('Windows');
    expect(profile.saveSettings).not.toHaveBeenCalled();
});

it.each(['', 'fixture'])(
    'tests a manual profile using the supplied password case %#',
    async (password) => {
        // Arrange
        const { service } = setup();
        Object.assign(service.settings.account, { useWindowsAuth: false, username: 'test-user' });

        // Act
        const result = await service.testConnection({ settings: service.settings, password });

        // Assert
        expect(result.ok).toBe(!!password);
        expect(remote.fetchCalendarView).toHaveBeenCalledTimes(password ? 1 : 0);
    },
);

it('does not retry after an authentication error when consent is declined', async () => {
    // Arrange
    const { service } = setup();
    remote.fetchCalendarView.mockRejectedValueOnce(new OwaError('auth', 'denied'));
    await service.syncNow();
    const confirm = vi.fn(async () => false);

    // Act
    const request = service.testConnection({ settings: service.settings }, undefined, confirm);

    // Assert
    await expect(request).rejects.toThrow('отменен');
    expect(confirm).toHaveBeenCalledOnce();
    expect(remote.fetchCalendarView).toHaveBeenCalledOnce();
});

it('discards a connection probe after the service has stopped', async () => {
    // Arrange
    const { service } = setup();
    const pending = Promise.withResolvers<Array<typeof event>>();
    remote.fetchCalendarView.mockReturnValueOnce(pending.promise);

    // Act
    const request = service.testConnection({ settings: service.settings });
    await vi.advanceTimersByTimeAsync(0);
    service.stop();
    pending.resolve([event]);
    const result = await request;

    // Assert
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Аккаунт изменился');
});

it('discards a stored certificate once and persists the new policy', () => {
    // Arrange
    const { service, profile } = setup();
    Object.assign(service.settings.account, {
        trustedCertHost: 'mail.example.org',
        trustedCertFingerprint: 'a'.repeat(64),
    });

    // Act
    service.forgetCertificate();
    service.forgetCertificate();

    // Assert
    expect(service.settings.account.trustedCertHost).toBeUndefined();
    expect(service.settings.account.trustedCertFingerprint).toBeUndefined();
    expect(profile.saveSettings).toHaveBeenCalledOnce();
});

it('skips synchronization without a server and reports non-OWA exceptions', async () => {
    // Arrange
    const { service } = setup();
    const server = service.settings.account.serverUrl;
    service.settings.account.serverUrl = '';

    // Act
    await service.syncNow();
    const empty = service.sync.phase;
    service.settings.account.serverUrl = server;
    remote.fetchCalendarView.mockRejectedValueOnce(new Error('offline'));
    await service.syncNow();

    // Assert
    expect(empty).toBe('notConfigured');
    expect(service.sync).toMatchObject({ phase: 'error', errorKind: 'other', error: 'offline' });
    expect(remote.fetchCalendarView).toHaveBeenCalledOnce();
});

it.each(['stale', 'offline', 'unconfigured', 'missingTime', 'self'])(
    'combines availability for %s data',
    async (mode) => {
        // Arrange
        const { service } = setup();
        const self = { email: address, digits: '00' };
        const people = [self];
        vi.spyOn(service, 'availability').mockResolvedValue({
            ...period,
            slotMinutes: 30,
            people,
            self: mode === 'self' ? self : undefined,
        });
        if (mode === 'missingTime') service.sync = { phase: 'ok' };
        const calendars = mode === 'unconfigured' ? [] : [service];

        // Act
        const result = combinedAvailability(service, calendars, { ...period, emails: [address] });
        if (mode === 'stale') service.stop();

        // Assert
        if (mode === 'unconfigured') await expect(result).rejects.toThrow('не настроен');
        else if (mode === 'self') await expect(result).resolves.toMatchObject({ people: [], self });
        else await expect(result).resolves.toMatchObject({ self: { digits: '44' } });
    },
);
