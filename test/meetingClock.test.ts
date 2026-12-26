import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { formFromPrefill } from '../src/renderer/create-form-state';
import {
    endsNextDay,
    slotFromPrefill,
    slotMinutes,
    slotRange,
    withDate,
    withDuration,
    withEnd,
    withStart,
} from '../src/shared/meeting-form';
import { parseMeetingText } from '../src/shared/meeting-text';
import { parseCreatePrefill } from '../src/shared/validate';

beforeEach(() => {
    vi.stubEnv('TZ', 'Europe/Berlin');
});
afterEach(() => vi.unstubAllEnvs());

it.each([
    ['2027-03-27', '04:15'],
    ['2027-10-30', '02:15'],
    ['2027-04-07', '03:15'],
])('keeps the preview instants in a 90-minute draft prepared on %s', (date, expected) => {
    const now = new Date(`${date}T09:00`);
    const parsed = parseMeetingText('Review tomorrow at 01:45 for 90 minutes', now, false)!;
    const start = parsed.start!;
    const end = new Date(+start + parsed.duration * 60_000);
    const prefill = parseCreatePrefill({ start: start.toISOString(), end: end.toISOString() });
    const { slot } = formFromPrefill(prefill, now);

    expect(slot).toMatchObject({ start: '01:45', end: expected });
    expect(slotMinutes(slot)).toBe(90);
    expect(slotRange(slot)).toEqual({ start, end });
    expect(slotMinutes(withStart(slot, '01:50'))).toBe(90);
    expect(slotMinutes(withDuration(slot, 60))).toBe(60);
    expect(slotMinutes(withEnd(slot, '04:00'))).toBe(
        (+new Date(`${slot.date}T04:00`) - +start) / 60_000,
    );
});

it.each([
    ['2027-10-31T02:45:00+02:00', '2027-10-31T02:15:00+01:00'],
    ['2027-10-31T02:15:00+02:00', '2027-10-31T02:15:00+01:00'],
    ['2027-10-31T02:15:00+01:00', '2027-10-31T03:15:00+01:00'],
])('distinguishes the repeated hour from an overnight meeting starting at %s', (start, end) => {
    const slot = slotFromPrefill({ start, end }, new Date());
    expect(slotRange(slot)).toEqual({ start: new Date(start), end: new Date(end) });
    expect(endsNextDay(slot)).toBe(false);
    expect(slotRange(withDuration(slot, 30))?.start).toEqual(new Date(start));
});

it('keeps the date of the end across a 23-hour calendar day', () => {
    const start = '2027-03-28T00:00:00+01:00';
    const end = '2027-03-29T00:00:00+02:00';
    const slot = slotFromPrefill({ start, end }, new Date());
    expect(slotMinutes(slot)).toBe(23 * 60);
    expect(slotRange(slot)?.end).toEqual(new Date(end));
    expect(endsNextDay(slot)).toBe(true);
});

it('keeps elapsed time when the date changes and rejects nonexistent manual clock readings', () => {
    const ordinary = { date: '2027-03-27', start: '01:45', end: '03:15', duration: 90 };
    const spring = withDate(ordinary, '2027-03-28');
    expect(spring.end).toBe('04:15');
    expect(slotMinutes(spring)).toBe(90);
    expect(slotRange(withStart(spring, '02:15'))).toBeNull();
    expect(slotRange(withEnd(spring, '02:15'))).toBeNull();
    const autumn = withDate(spring, '2027-10-31');
    expect(autumn.end).toBe('02:15');
    expect(slotMinutes(autumn)).toBe(90);
    expect(withDate(autumn, ordinary.date)).toEqual(ordinary);
});
