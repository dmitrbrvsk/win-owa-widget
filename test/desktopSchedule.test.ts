import { expect, it, vi } from 'vitest';

import { type WatchRow } from '../src/shared/slot-watch';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

const period = { start: '2027-01-12T06:00:00.000Z', end: '2027-01-14T15:00:00.000Z' };
const input = {
    ...period,
    emails: ['guest@example.org'],
    minutes: 30,
    from: 8,
    until: 20,
    skipLunch: false,
    weekends: false,
    buffer: 0,
};
async function watch(locale = 'en') {
    const h = await online(locale);
    await h.call('settings', 'openAvailability');
    const rows = (await h.call('availability', 'watchSlots', {
        kind: 'start',
        input,
    })) as WatchRow[];
    const [notice, actions] = h.notifications.showToast.mock.calls.at(-1)!;
    return { ...h, notice, actions, first: rows[0] };
}
it.each(['en', 'ru'])(
    'opens a prefilled draft from a confirmed time alert in %s',
    async (locale) => {
        // Arrange
        const h = await watch(locale);

        // Act
        if (locale === 'en') h.actions.onClick?.();
        else h.actions.onAction?.('open');
        await vi.advanceTimersByTimeAsync(0);
        const draft = await h.call('create', 'getCreatePrefill');

        // Assert
        expect(h.notice.title).toBe(locale === 'en' ? 'A time opened up' : 'Нашлось общее время');
        expect(draft).toMatchObject({
            attendees: input.emails,
            start: new Date(h.first.found!).toISOString(),
        });
        expect(h.client.getAvailability).toHaveBeenCalledTimes(2);
    },
);

it('skips the advertised time and offers the next confirmed slot', async () => {
    // Arrange
    const h = await watch();

    // Act
    h.actions.onAction?.('snooze');
    await vi.advanceTimersByTimeAsync(0);
    const [row] = (await h.call('availability', 'watchSlots', { kind: 'list' })) as WatchRow[];

    // Assert
    expect(row.found).toBeGreaterThan(h.first.found!);
    expect(h.notifications.showToast).toHaveBeenCalledTimes(2);
});

it('invalidates an outstanding slot offer in privacy mode', async () => {
    // Arrange
    const h = await watch();
    await h.call('settings', 'setPrivacyMode', true);

    // Act
    h.actions.onClick?.();
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(() => h.win('create')).toThrow();
    expect(h.client.getAvailability).toHaveBeenCalledOnce();
});

it('returns to availability when an expired offer is clicked', async () => {
    // Arrange
    const h = await watch();
    await h.call('availability', 'watchSlots', { kind: 'stop', id: h.first.id });
    const win = h.win('availability');
    win.close();

    // Act
    h.actions.onClick?.();
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(h.win('availability')).not.toBe(win);
    expect(() => h.win('create')).toThrow();
});

it('loads alternatives from the selected calendar and keeps the original slot free of suggestions', async () => {
    // Arrange
    const h = await online();
    h.tray.emit('click');
    const event = (await h.snap('settings')).events[0];

    // Act
    const result = (await h.call('popup', 'alternativeTimes', event.id)) as {
        choices: Array<{ start: string }>;
        partial: boolean;
    };

    // Assert
    expect(result.partial).toBe(true);
    expect(result.choices).toHaveLength(3);
    expect(result.choices.every((c) => c.start !== event.start)).toBe(true);
});

it('rejects alternatives requested by settings or for a missing event', async () => {
    // Arrange
    const h = await bootWidget();
    await h.call('popup', 'openSettings');
    const event = (await h.snap()).events[2];

    // Act
    const valid = await h.call('popup', 'alternativeTimes', event.id);
    const invalid = await Promise.allSettled([
        h.call('settings', 'alternativeTimes', event.id),
        h.call('popup', 'alternativeTimes', 'missing'),
    ]);

    // Assert
    expect(valid).toHaveProperty('choices');
    expect(invalid.map((r) => r.status)).toEqual(['rejected', 'rejected']);
});

it('drops details if the calendar becomes private before alternatives return', async () => {
    // Arrange
    const h = await online();
    h.tray.emit('click');
    const event = (await h.snap('settings')).events[0];
    const waiting = Promise.withResolvers<{ attendees: never[] }>();
    h.client.fetchDetails.mockReturnValueOnce(waiting.promise);

    // Act
    const request = h.call('popup', 'alternativeTimes', event.id);
    await h.call('settings', 'setPrivacyMode', true);
    waiting.resolve({ attendees: [] });

    // Assert
    await expect(request).rejects.toThrow();
    expect(h.client.getAvailability).not.toHaveBeenCalled();
});

it('only exports from the statistics window and respects cancellation', async () => {
    // Arrange
    const h = await bootWidget();
    await h.call('popup', 'openStats');
    const days = [
        {
            date: '2027-01-11',
            meetings: 1,
            scheduledMinutes: 30,
            busyMinutes: 30,
            workMinutes: 480,
            busyWorkMinutes: 30,
            outsideWorkMinutes: 0,
            focusMinutes: 450,
            longestFocusMinutes: 450,
            recurringMeetings: 0,
            recurringMinutes: 0,
            allDay: 0,
        },
    ];

    // Act
    const cancelled = await h.call('stats', 'exportMeetingStats', days);
    const wrong = h.call('popup', 'exportMeetingStats', days);

    // Assert
    expect(cancelled).toBe(false);
    await expect(wrong).rejects.toThrow('statistics window');
});
