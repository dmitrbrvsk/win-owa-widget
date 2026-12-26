import { expect, it } from 'vitest';

import { EMPTY_MEETING } from '../src/shared/meeting-extras';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

it.each(['getDetails', 'getAttendeesForSearch'] as const)(
    'discards late %s after privacy mode starts',
    async (key) => {
        // Arrange
        const h = await online();
        const { id } = (await h.snap('settings')).events[0];
        const wait = Promise.withResolvers<{ attendees: Array<{ name: string }> }>();
        h.client.fetchDetails.mockReturnValueOnce(wait.promise);

        // Act
        const request = h.call('settings', key, id);
        await h.call('settings', 'setPrivacyMode', true);
        wait.resolve({ attendees: [{ name: 'Private' }] });
        const result = await request;

        // Assert
        expect(result).toEqual(key === 'getDetails' ? { attendees: [] } : []);
        expect(h.client.fetchDetails).toHaveBeenCalledOnce();
    },
);

it('resizes an active popup and applies the saved language to tray items', async () => {
    // Arrange
    const h = await online();
    h.tray.emit('click');
    const popup = h.win('popup');

    // Act
    await h.save({ popupSize: 'compact', language: 'ru' });
    await h.call('popup', 'copyText', 'Agenda');
    await h.call('popup', 'closeWindow');
    const labels = h.menu.buildFromTemplate.mock.calls.at(-1)?.[0].map((entry) => entry.label);

    // Assert
    expect(popup.setSize).toHaveBeenCalledWith(360, 540);
    expect(labels).toContain('Скопировать окна на сегодня и завтра');
    expect(h.clipboard.writeText).toHaveBeenCalledWith('Agenda');
    expect(popup.visible).toBe(false);
});

it('rejects duplicate profiles and malformed visibility filters', async () => {
    // Arrange
    const h = await online();
    const work = { serverUrl: 'work.example.org', label: 'Duplicate', username: '' };

    // Act
    const duplicate = await h.call('settings', 'addAccount', work).catch((e: unknown) => e);
    const invalid = await h
        .call('settings', 'setAccountVisible', h.account, 1)
        .catch((e: unknown) => e);

    // Assert
    expect(String(duplicate)).toContain('уже добавлен');
    expect(invalid).toBeInstanceOf(TypeError);
    expect((await h.snap('settings')).accounts).toHaveLength(1);
});

it('cancels a change of mail server before committing the new settings', async () => {
    // Arrange
    const h = await online();
    const { settings } = await h.snap('settings');
    h.prompt.mockResolvedValue({ response: 0 });

    // Act
    const saving = h.save({ account: { ...settings.account, serverUrl: 'new.example.org' } });

    // Assert
    await expect(saving).rejects.toThrow('отменена');
    expect((await h.snap('settings')).settings.account.serverUrl).toBe(settings.account.serverUrl);
});

it('validates notes and stops a burst of writes before persisting excess data', async () => {
    // Arrange
    const h = await bootWidget();
    const { id } = (await h.snap()).events[0];

    // Act
    const invalid = await h.call('popup', 'setNote', id, 123).catch((e: unknown) => e);
    const results = await Promise.allSettled(
        Array.from({ length: 60 }, (_, i) => h.call('popup', 'setNote', id, String(i))),
    );
    const last = await h.call('popup', 'getNote', id);

    // Assert
    expect(invalid).toBeInstanceOf(TypeError);
    expect(results.at(-1)?.status).toBe('rejected');
    expect(last).toBe('58');
});

it('rechecks privacy after a link confirmation and rejects malformed targets', async () => {
    // Arrange
    const h = await bootWidget();
    const {
        events,
        participantGroups: { account },
    } = await h.snap();
    const { id } = events[0];
    const url = 'https://example.org/review';
    await h.call(
        'popup',
        'saveMeetingExtras',
        account,
        id,
        { ...EMPTY_MEETING, links: [{ title: 'Agenda', url }] },
        EMPTY_MEETING,
    );
    const pending = Promise.withResolvers<{ response: number }>();
    const open = (target: unknown) => h.call('popup', 'openPreparationLink', account, id, target);

    // Act
    const invalid = await open(null).catch((e: unknown) => e);
    await open(url);
    h.prompt.mockReturnValueOnce(pending.promise);
    const request = open(url);
    await h.call('popup', 'setPrivacyMode', true);
    pending.resolve({ response: 1 });
    const errors = await Promise.allSettled([request, open(url)]);

    // Assert
    expect(invalid).toBeInstanceOf(Error);
    expect(errors.map((e) => e.status)).toEqual(['rejected', 'rejected']);
    expect(h.shell.openExternal).not.toHaveBeenCalled();
    expect(h.prompt).toHaveBeenCalledTimes(2);
});

it.each(['en', 'ru'])(
    'warns about conflicts before rescheduling and keeps the original time in %s',
    async (locale) => {
        // Arrange
        const h = await bootWidget(true, locale);
        h.prompt.mockResolvedValueOnce({ response: 1 });
        const draft = {
            start: '2027-01-14T06:00:00Z',
            end: '2027-01-14T06:30:00Z',
            title: 'Review',
            location: 'Room',
            body: 'Agenda',
            requiredAttendees: ['guest@example.org'],
            optionalAttendees: [],
        };
        await h.call('popup', 'createMeeting', draft);
        const { events } = await h.snap();
        const current = events.find((e) => e.title === draft.title)!;
        const slot = events.find((e) => e.title === 'Планирование спринта')!;
        const input = { id: current.id, expectedChangeKey: current.changeKey };

        // Act
        const same = await h
            .call('popup', 'rescheduleMeeting', {
                ...input,
                start: current.start,
                end: current.end,
            })
            .catch((e: unknown) => e);
        await h.call('popup', 'rescheduleMeeting', { ...input, start: slot.start, end: slot.end });
        const unchanged = (await h.snap()).events.find((e) => e.id === current.id);

        // Assert
        expect(String(same)).toContain('не изменилось');
        expect(JSON.stringify(h.prompt.mock.calls.at(-1))).toContain(
            locale === 'en' ? 'Conflicts with other meetings' : 'Пересечения с другими встречами',
        );
        expect(unchanged?.start).toBe(current.start);
    },
);

it('rejects invalid and private meeting moves before confirmation', async () => {
    // Arrange
    const h = await bootWidget();
    const { id } = (await h.snap()).events[2];
    await h.call('popup', 'setPrivacyMode', true);

    // Act
    const results = await Promise.allSettled([
        h.call('popup', 'rescheduleMeeting', null),
        h.call('popup', 'rescheduleMeeting', { id }),
        h.call('popup', 'openEditMeeting', id),
    ]);

    // Assert
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'fulfilled']);
    expect(h.prompt).not.toHaveBeenCalled();
    expect(() => h.win('create')).toThrow();
});
