import { expect, it, vi } from 'vitest';

import { type CalendarService } from '../src/main/calendar-service';
import { OwaError } from '../src/main/owa/errors';

import {
    address,
    before,
    draft,
    event,
    remote,
    setup,
    STALE_MEETING_MESSAGE,
} from './calendarFixture';

const writes = (service: CalendarService) => ({
    createMeeting: () => service.createMeeting(draft),
    updateMeeting: () => service.updateMeeting(before, { ...before, title: 'Updated' }, ['title']),
    cancelMeeting: () => service.cancelMeeting(before),
});
it.each(['createMeeting', 'updateMeeting', 'cancelMeeting'] as const)(
    'refreshes after %s succeeds',
    async (operation) => {
        // Arrange
        const { service } = setup();
        await service.syncNow();
        remote.fetchCalendarView.mockClear();

        // Act
        await writes(service)[operation]();
        await vi.advanceTimersByTimeAsync(0);

        // Assert
        expect(remote[operation]).toHaveBeenCalledOnce();
        expect(remote.fetchCalendarView).toHaveBeenCalledOnce();
        expect(service.sync.phase).toBe('ok');
    },
);

it.each(['createMeeting', 'updateMeeting', 'cancelMeeting'] as const)(
    'reconciles an ambiguous %s failure without repeating the write',
    async (operation) => {
        // Arrange
        const { service } = setup();
        await service.syncNow();
        remote.fetchCalendarView.mockClear();
        const error = new OwaError('network', 'offline');
        remote[operation].mockRejectedValue(error);

        // Act
        const result = await writes(service)
            [operation]()
            .catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(0);

        // Assert
        expect(result).toBe(error);
        expect(remote[operation]).toHaveBeenCalledOnce();
        expect(remote.fetchCalendarView).toHaveBeenCalledOnce();
    },
);

it.each([true, false])(
    'blocks changes until a client is available or sign-in has recovered (%s)',
    async (rejected) => {
        // Arrange
        const { service } = setup();
        if (rejected) {
            remote.fetchCalendarView.mockRejectedValueOnce(new OwaError('auth', 'sign in'));
            await service.syncNow();
        }

        // Act
        const actions = [
            ...Object.values(writes(service)),
            () => service.statsEvents(draft),
            () => service.personProfile(address),
        ];
        const errors = await Promise.all(
            actions.map(async (call) => call().catch((e: unknown) => e)),
        );
        const people = await service.resolvePeople('alex');
        const own = await service.ownAddress();

        // Assert
        for (const error of errors) expect(String(error)).toContain(rejected ? 'Вход' : 'Аккаунт');
        expect(people).toEqual([]);
        expect(own).toBeUndefined();
        expect(remote.createMeeting).not.toHaveBeenCalled();
    },
);

it.each([
    [true, false, false],
    [false, true, false],
    [true, true, true],
] as const)('rejects stale edit snapshots %#', async (recurring, occurrence, strict) => {
    // Arrange
    const { service } = setup({ ...event, isRecurring: recurring });
    remote.verifyCalendarItem.mockResolvedValue({ changeKey: 'new', occurrence });
    await service.syncNow();

    // Act
    const error = await service.meetingBefore(event.id, true, strict).catch((e: unknown) => e);

    // Assert
    expect(String(error)).toContain(STALE_MEETING_MESSAGE);
    expect(remote.updateMeeting).not.toHaveBeenCalled();
});

it('removes incomplete attendee records and normalizes absent meeting fields', async () => {
    // Arrange
    const { service } = setup({ ...event, location: undefined });
    remote.verifyCalendarItem.mockResolvedValue({ changeKey: 'key', occurrence: false });
    await service.syncNow();

    // Act
    const input = await service.meetingBefore(event.id, true, true);

    // Assert
    expect(input).toMatchObject({
        requiredAttendees: [address],
        optionalAttendees: [],
        body: '',
        location: '',
        occurrence: false,
    });
});

it.each([
    event,
    { ...event, isOrganizer: false, changeKey: undefined },
    { ...event, isOrganizer: false, isCancelled: true },
])('prevents responses to ineligible meetings %#', (item) => {
    // Arrange
    const { service } = setup(item);

    // Act
    const reply = () => service.replyTarget(item.id);

    // Assert
    expect(reply).toThrow();
    expect(remote.respond).not.toHaveBeenCalled();
});

it.each([
    { ...event, isOrganizer: false },
    { ...event, isCancelled: true },
])('rejects editing without an active organizer meeting %#', async (item) => {
    // Arrange
    const { service } = setup(item);

    // Act
    const error = await service.meetingBefore(item.id).catch((e: unknown) => e);

    // Assert
    expect(error).toBeInstanceOf(Error);
    expect(remote.fetchDetails).not.toHaveBeenCalled();
});

it('updates a reply immediately and schedules one background reconciliation', async () => {
    // Arrange
    const { service } = setup({ ...event, isOrganizer: false, responseType: 'tentative' });
    await service.syncNow();
    remote.fetchCalendarView.mockClear();

    // Act
    await service.respond(event.id, 'accept', 'Thanks');
    const status = service.events[0].responseType;
    await vi.advanceTimersByTimeAsync(1500);

    // Assert
    expect(status).toBe('accepted');
    expect(remote.respond).toHaveBeenCalledWith(event.id, event.changeKey, 'accept', 'Thanks');
    expect(remote.fetchCalendarView).toHaveBeenCalledOnce();
});

it('keeps the existing profile settings when storage and lookup services fail', async () => {
    // Arrange
    const { service } = setup();
    await service.syncNow();
    remote.resolveNames.mockRejectedValue(new Error('offline'));
    remote.ownAddress.mockRejectedValue(new Error('offline'));

    // Act
    const names = await service.resolvePeople('alex');
    const own = await service.ownAddress();
    const write = () => service.setNote(event.id, 'Draft');

    // Assert
    expect(names).toEqual([]);
    expect(own).toBeUndefined();
    expect(write).toThrow();
    expect(service.getNote(event.id)).toBe('');
});

it('saves launch preferences once and refreshes the selected cache', async () => {
    // Arrange
    const { service, profile } = setup();
    await service.syncNow();
    const change = vi.fn();
    service.on('changes', change);
    remote.fetchCalendarView.mockResolvedValue([
        { ...event, title: 'Updated', end: '2027-01-11T11:00:00Z' },
    ]);

    // Act
    service.setLaunchAtLogin(true);
    service.setLaunchAtLogin(true);
    service.setSharedSettings({ ...service.settings, syncIntervalMinutes: 15 });
    await service.syncNow();
    await service.clearCache();
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(profile.saveSettings).toHaveBeenCalledOnce();
    expect(profile.clearCache).toHaveBeenCalledOnce();
    expect(service.events[0].title).toBe('Updated');
    expect(change).toHaveBeenCalled();
});

it('reports server changes without saving the draft', () => {
    // Arrange
    const { service, profile } = setup();
    const { settings } = service;

    // Act
    const changed = service.serverChangeOf({
        settings: {
            ...settings,
            account: { ...settings.account, serverUrl: 'mail.new.example.org' },
        },
    });
    const same = service.serverChangeOf({ settings });

    // Assert
    expect(changed).toBe('mail.new.example.org');
    expect(same).toBeNull();
    expect(profile.saveSettings).not.toHaveBeenCalled();
});

it('keeps demo changes isolated from the remote client', async () => {
    // Arrange
    const { service } = setup(event, true);
    await service.syncNow();
    await service.createMeeting(draft);
    await service.syncNow();
    const created = service.events.find((e) => e.id.startsWith('demo-new-'))!;

    // Act
    const old = await service.meetingBefore(created.id);
    await service.updateMeeting(old, { ...old, title: 'Updated', recurrence: { kind: 'none' } }, [
        'title',
    ]);
    const edited = await service.meetingBefore(created.id);
    const attendees = await service.attendeesForSearch(created.id);
    await service.cancelMeeting(old);
    const own = await service.ownAddress();
    const profile = await service.personProfile(address);
    const org = await service.organizationHierarchy(address);
    const people = await service.resolvePeople('a');
    const stats = await service.statsEvents(draft);

    // Assert
    expect(edited.title).toBe('Updated');
    expect(service.events.some((e) => e.id === old.id)).toBe(false);
    expect(attendees).toEqual([]);
    expect(own).toBe('demo.me@example.com');
    expect(profile).toBeUndefined();
    expect(org).toBeDefined();
    expect(Array.isArray(people)).toBe(true);
    expect(Array.isArray(stats)).toBe(true);
    expect(remote.fetchCalendarView).not.toHaveBeenCalled();
});
