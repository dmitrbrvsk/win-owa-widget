// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

import { demo, tick } from './demoScreen';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true }));
const draft = {
    title: 'Updated',
    start: '2027-01-11T09:00:00Z',
    end: '2027-01-11T10:00:00Z',
    location: 'Room',
    body: 'Agenda',
    requiredAttendees: ['guest@example.org'],
    optionalAttendees: [],
    recurrence: { kind: 'none' } as const,
};
it.each(['accept', 'decline'] as const)(
    'persists %s replies in the demo snapshot',
    async (action) => {
        // Arrange
        const { api, snap } = await demo();
        const event = snap.events[0];
        const changed = vi.fn();
        const off = api.onSnapshot(changed);

        // Act
        const result = await api.replyToMeeting({ eventId: event.id, action, comment: 'Thanks' });
        off();
        await api.setNote(event.id, '');
        const next = await api.getSnapshot();

        // Assert
        expect(changed).toHaveBeenCalledOnce();
        expect(result.status).toBe('replied');
        expect(next.events[0].responseType).toBe(action === 'accept' ? 'accepted' : 'declined');
        expect(next.noteIds).toEqual([]);
    },
);

it.each(['cancel', 'error'])('leaves the calendar intact on reply %s', async (mode) => {
    // Arrange
    const { api, snap } = await demo(`${mode}=reply`);

    // Act
    const result = await api
        .replyToMeeting({ eventId: snap.events[0].id, action: 'decline', comment: 'No' })
        .catch((e: unknown) => e);
    const next = await api.getSnapshot();

    // Assert
    if (mode === 'error') expect(result).toBeInstanceOf(Error);
    else expect(result).toEqual({ status: 'cancelled' });
    expect(next.events).toEqual(snap.events);
});

it.each(['error=create', 'cancel=1', 'lang=en'])(
    'resolves deferred meeting creation in demo mode %s',
    async (query) => {
        // Arrange
        const { api } = await demo(query);

        // Act
        const pending = api.createMeeting(draft).catch((e: unknown) => e);
        await tick();
        const result = await pending;

        // Assert
        if (query.startsWith('error')) expect(result).toBeInstanceOf(Error);
        else if (query.startsWith('cancel')) expect(result).toEqual({ status: 'cancelled' });
        else expect(result).toEqual({ status: 'created', invited: 1 });
    },
);

it('preserves organizer changes across language switches and isolates notes', async () => {
    // Arrange
    const { api, snap } = await demo();
    const event = snap.events.find((e) => e.isOrganizer && !e.isAllDay)!;
    const prefill = vi.fn();
    const off = api.onCreatePrefill(prefill);

    // Act
    await api.openEditMeeting(event.id);
    const edit = await api.getCreatePrefill();
    await api.openCreateMeeting();
    off();
    const result = await api.editMeeting({ ...draft, id: event.id });
    await api.saveSettings({ settings: { ...snap.settings, language: 'ru' } });
    const next = await api.getSnapshot();
    const details = await api.getDetails(event.id);

    // Assert
    expect(prefill).toHaveBeenLastCalledWith({});
    expect(edit?.editId).toBe(event.id);
    expect(result).toMatchObject({ status: 'updated', invited: 1 });
    expect(next.events.find((e) => e.id === event.id)?.title).toBe(draft.title);
    expect(details.bodyText).toBe(draft.body);
});

it('blocks operations tied to a previous account or privacy state', async () => {
    // Arrange
    const { api, snap } = await demo();
    const { account } = snap.participantGroups;
    const item = snap.events[0];

    // Act
    await api.setPrivacyMode(true);
    const attempts = await Promise.allSettled([
        api.getMeetingTemplates(account),
        api.getPreparation(account, item.id),
        api.getAvailability({ ...draft, emails: [] }),
        api.getStatsEvents(draft),
        api.conference({ kind: 'get' }),
        api.alternativeTimes(item.id),
        api.reserveFocusPlan({ slots: [] }),
        api.rescheduleMeeting({
            id: item.id,
            start: item.start,
            end: item.end,
            expectedChangeKey: 'key',
        }),
    ]);
    const exported = await api.exportMeetingStats([]);
    await api.setPrivacyMode(false);
    const missing = await api.getPreparation(account, 'missing').catch((e: unknown) => e);

    // Assert
    expect(attempts.every((r) => r.status === 'rejected')).toBe(true);
    expect(exported).toBe(false);
    expect(missing).toBeInstanceOf(Error);
});

it('records first-run choices only once and returns to the popup on replay', async () => {
    // Arrange
    const { api } = await demo('lang=en&firstRun=1');
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    // Act
    await api.openPrivacyPolicy();
    await api.finishWelcome(false, { launchAtLogin: true, checkUpdates: false });
    const first = location.hash;
    await api.finishWelcome(false, { launchAtLogin: false, checkUpdates: true });
    const replay = location.hash;
    await api.finishWelcome(true);
    const next = await api.getSnapshot();

    // Assert
    expect(open).toHaveBeenCalledOnce();
    expect(first).toBe('#/settings');
    expect(replay).toBe('#/popup');
    expect(location.hash).toBe('#/settings');
    expect(next.settings).toMatchObject({ launchAtLogin: true, welcomeDone: true });
    expect(next.updateNotice?.enabled).toBe(false);
});

it('retains the downloaded update after switching to manual checks', async () => {
    // Arrange
    const { api, snap } = await demo('update=install');
    const version = snap.updateNotice!.availableVersion!;
    const changed = vi.fn();
    api.onSnapshot(changed);

    // Act
    const check = await api.checkForUpdates();
    await api.downloadUpdate(version);
    await api.setUpdateNotifications(false);
    await api.installUpdate(version);
    const next = await api.getSnapshot();

    // Assert
    expect(check.status).toBe('available');
    expect(next.updateNotice?.manualVersion).toBe(version);
    expect(next.updateNotice?.install).toMatchObject({
        phase: 'downloaded',
        version,
        percent: 100,
    });
    expect(changed.mock.calls.length).toBeGreaterThanOrEqual(3);
});
