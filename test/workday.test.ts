import { expect, it, vi } from 'vitest';

import { callAlerts, canWarnOrganizer, linkMissing } from '../src/shared/call-alerts';
import { describeChange, describeChanges, diffEvents } from '../src/shared/changes';
import { planSeries, type SeriesInput } from '../src/shared/series-planner';
import { teamStats } from '../src/shared/team-stats';
import { reminderToast } from '../src/shared/toasts';
import { type AvailabilityRequest, type EventAttendee } from '../src/shared/types';

import { event, RANGE } from './mcpCatalogFixtures';

const now = new Date('2026-10-16T08:50:00Z');
const linked = event({
    joinUrl: 'https://meet.google.com/abc-defg-hij',
    organizerEmail: 'person@example.com',
});
const free = (r: AvailabilityRequest) => {
    const digits = '0'.repeat(Math.ceil((Date.parse(r.end) - Date.parse(r.start)) / 1_800_000));
    return {
        ...r,
        slotMinutes: 30,
        self: { email: 'me@example.com', digits },
        people: r.emails.map((email) => ({ email, digits })),
    };
};
const series: SeriesInput = {
    startDate: '2027-01-11',
    duration: 45,
    fromHour: 9,
    toHour: 11,
    required: ['dev@example.com'],
    optional: ['lead@example.com'],
    recurrence: { kind: 'daily', end: { kind: 'count', count: 3 } },
};

it('uses the entire recurring interval, separates conflicts from missing data and ranks optional attendance', async () => {
    const options = await planSeries(
        series,
        async (r) => {
            const result = free(r);
            const row = result.people[0];
            const digits = [...row.digits];
            digits[19] = '2';
            digits[48 + 19] = '4';
            row.digits = digits.join('');
            result.people[1].digits = '2'.repeat(digits.length);
            return result;
        },
        0,
    );
    expect(options[0]).toMatchObject({
        slot: { start: '10:00', end: '10:45' },
        free: 3,
        optionalFree: 0,
        total: 3,
    });
    expect(options[1]).toMatchObject({
        free: 1,
        conflicts: ['2027-01-11'],
        unknown: ['2027-01-12'],
    });
});

it('searches weekdays across multiple bounded windows and respects the sample limit', async () => {
    const load = vi.fn(async (r: AvailabilityRequest) => {
        expect(Date.parse(r.end) - Date.parse(r.start)).toBeLessThanOrEqual(14 * 86_400_000);
        const result = free(r);
        const digits = [...result.self.digits];
        for (let i = 0; i < digits.length; i++)
            if (new Date(Date.parse(r.start) + i * 1_800_000).getDay() !== 2) digits[i] = '2';
        result.self.digits = digits.join('');
        return result;
    });
    const options = await planSeries(
        { ...series, recurrence: { kind: 'biweekly', end: { kind: 'count', count: 30 } } },
        load,
        0,
    );
    expect(load).toHaveBeenCalledTimes(12);
    expect(options[0]).toMatchObject({ free: 12, total: 12, slot: { date: '2027-01-12' } });
});

it('skips weekends and past times, and never recommends unknown availability', async () => {
    const input = {
        ...series,
        recurrence: { kind: 'weekdays', end: { kind: 'until', date: '2027-01-18' } },
    } as const;
    const options = await planSeries(
        input,
        async (r) => free(r),
        new Date(2027, 0, 11, 9, 29).getTime(),
    );
    expect(options[0]).toMatchObject({ total: 6, slot: { start: '09:30' } });
    expect(await planSeries(input, async (r) => ({ ...free(r), self: undefined }), 0)).toEqual([]);
});

it('combines a move, link and room replacement into one warning without exposing URLs', () => {
    const changed = { ...linked, location: 'Room 4', joinUrl: 'https://example.com/new' };
    const [venue] = diffEvents([linked], [changed], now);
    expect(venue).toMatchObject({ kind: 'venue', venue: 'both' });
    expect(describeChange(venue, now, 'ru').title).toContain('ссылка');
    expect(describeChange(venue, now, 'en').body).not.toContain('https');
    expect(
        describeChanges(
            Array.from({ length: 5 }, () => venue),
            now,
            'en',
        )[0].body,
    ).toContain('5');
    const moved = diffEvents([linked], [{ ...changed, end: '2026-10-16T11:00:00Z' }], now);
    expect(moved).toHaveLength(1);
    expect(describeChange(moved[0], now, 'en').title).toContain('call link');
    expect(diffEvents([linked], [{ ...changed, isCancelled: true }], now)[0].kind).toBe(
        'cancelled',
    );
    expect(diffEvents([linked], [{ ...changed, isOrganizer: true }], now)).toEqual([]);
});

it('checks links at ten minutes, validates the description and ignores personal events', () => {
    expect(callAlerts([event()], new Date(now.getTime() - 1))).toEqual([]);
    expect(
        callAlerts(
            [
                event(),
                linked,
                event({ isCancelled: true }),
                event({ isAllDay: true }),
                event({ responseType: 'declined' }),
            ],
            now,
        ),
    ).toEqual([{ event: event(), kind: 'missing' }]);
    expect(linkMissing(event(), { attendees: [], bodyText: linked.joinUrl })).toBe(false);
    expect(linkMissing(event({ isOrganizer: true }), { attendees: [] })).toBe(false);
    expect(linkMissing(event(), { attendees: [] })).toBe(true);
});

it('prompts a transition only during an active meeting and never for a declined call', () => {
    const current = event({ id: 'earlier', start: '2026-10-16T08:00:00Z', end: linked.start });
    const soon = new Date('2026-10-16T08:58:00Z');
    expect(callAlerts([current, linked], soon)).toEqual([{ event: linked, kind: 'switch' }]);
    expect(callAlerts([linked], soon)).toEqual([]);
    expect(callAlerts([current, { ...linked, responseType: 'declined' }], soon)).toEqual([]);
});

it('limits the native late button to one identified organizer, excluding ended and cancelled events', () => {
    expect(reminderToast([linked], now, 'en').body).toContain('person@example.com');
    expect(reminderToast([linked], now, 'en').buttons.map((b) => b.id)).toContain('late');
    expect(reminderToast([linked, event()], now, 'en').buttons.map((b) => b.id)).not.toContain(
        'late',
    );
    for (const e of [
        event(),
        { ...linked, isOrganizer: true },
        { ...linked, isCancelled: true },
        { ...linked, end: now.toISOString() },
    ])
        expect(canWarnOrganizer(e, now.getTime())).toBe(false);
});

it('counts organizer once, deduplicates guests, clips time and exposes missing team data', async () => {
    const own = event({ isOrganizer: true, organizerEmail: 'me@example.com' });
    const attendees: EventAttendee[] = ['me', 'alice', 'ALICE', 'bob', 'declined'].map((name) => ({
        name,
        email: `${name}@example.com`,
        kind: 'required',
        response: name === 'declined' ? 'declined' : 'accepted',
    }));
    const result = await teamStats(
        [
            own,
            { ...own, id: 'personal' },
            { ...own, id: 'failed' },
            event(),
            { ...own, isAllDay: true },
            { ...own, showAs: 'free' },
            { ...own, isCancelled: true },
        ],
        { ...RANGE, start: '2026-10-16T09:30:00Z' },
        async (e) => {
            if (e.id === 'failed') throw new Error('unavailable');
            return e.id === 'personal' ? [] : attendees;
        },
        vi.fn(),
    );
    expect(result).toEqual({ hours: 1.5, checked: 2, total: 3, meetings: 1 });
});

it('keeps shifted weekdays that fit before an inclusive series end', async () => {
    const options = await planSeries(
        {
            ...series,
            recurrence: { kind: 'weekly', end: { kind: 'until', date: '2027-01-25' } },
        },
        async (request) => {
            const answer = free(request);
            answer.self.digits = Array.from(answer.self.digits, (digit, i) =>
                new Date(Date.parse(request.start) + i * 1_800_000).getDay() === 2 ? digit : '2',
            ).join('');
            return answer;
        },
        0,
    );
    expect(options[0]).toMatchObject({ total: 2, free: 2, slot: { date: '2027-01-12' } });
});

it('includes link changes in the summary of a rescheduled series', () => {
    const before = Array.from({ length: 4 }, (_, i) => ({ ...linked, id: String(i) }));
    const after = before.map((e) => ({
        ...e,
        end: '2026-10-16T11:00:00Z',
        joinUrl: 'https://example.com/new',
    }));
    const [note] = describeChanges(diffEvents(before, after, now), now, 'en');
    expect(note.body).toContain('rescheduled: 4');
    expect(note.body).toContain('location or link: 4');
});

it('recognizes organizer response even if Exchange omits IsOrganizer', async () => {
    const own = {
        ...linked,
        responseType: 'organizer' as const,
        isOrganizer: false,
        joinUrl: undefined,
    };
    expect.soft(canWarnOrganizer(own, now.getTime())).toBe(false);
    expect.soft(linkMissing(own, { attendees: [] })).toBe(false);
    expect.soft(diffEvents([own], [{ ...own, location: 'Room 2' }], now)).toEqual([]);
    const result = await teamStats(
        [own],
        RANGE,
        async () => [{ name: 'Guest', kind: 'required', response: 'accepted' }],
        vi.fn(),
    );
    expect(result).toMatchObject({ meetings: 1, hours: 2 });
});

it.each([
    ['Переговорная «Байкал», 5 этаж', false],
    ['Meeting room Callisto', false],
    [undefined, true],
    ['Microsoft Teams Meeting', true],
    ['Онлайн', true],
    ['Байкал / Zoom', true],
])('expects a call link for location %s: %s', (location, expected) => {
    const alerts = callAlerts([event({ location })], now);
    expect(alerts.map((a) => a.kind)).toEqual(expected ? ['missing'] : []);
});
