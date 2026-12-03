import { describe, expect, it } from 'vitest';

import {
    buildGrid,
    type GridOptions,
    type GridPersonInput,
    slotCount,
    weekWindow,
} from '../src/shared/availability';
import { assignAttendeeRole } from '../src/shared/smartAttendees';
import {
    DEFAULT_SMART_PREFERENCES,
    smartMeetingPrefill,
    smartOptions,
    type SmartPreferences,
} from '../src/shared/smartAvailability';
import { type CalendarEvent } from '../src/shared/types';
import { parseCreatePrefill } from '../src/shared/validate';

import { ipcHarness } from './ipcSecurityHarness';

const now = new Date(2026, 11, 7, 7);
const week = weekWindow(now);
const start = week.start.getTime();
const end = week.end.getTime();
const at = (day: number, hour: number, minute = 0) =>
    new Date(2026, 11, day, hour, minute).getTime();
const count = slotCount(start, end);
const person = (
    email: string,
    digit: (ms: number) => string = () => '0',
    self = false,
): GridPersonInput => ({
    email,
    self,
    digits: Array.from({ length: count }, (_, i) => digit(start + i * 30 * 60_000)).join(''),
});
const busyAt =
    (from: number, to: number, status = '2') =>
    (ms: number) =>
        ms >= from && ms < to ? status : '0';
const model = (people: GridPersonInput[], opts: Partial<GridOptions> = {}) =>
    buildGrid(start, end, people, {
        workdayStartHour: 8,
        workdayEndHour: 18,
        showWeekends: false,
        ...opts,
    });
const search = (
    preferences: Partial<SmartPreferences> = {},
    optionalEmails: string[] = [],
    ownEvents: CalendarEvent[] = [],
) => ({
    preferences: { ...DEFAULT_SMART_PREFERENCES, ...preferences },
    optionalEmails,
    ownEvents,
});
const me = () => person('me@example.com', () => '0', true);

describe('smart scheduling', () => {
    it('blocks required conflicts while ranking optional participation and preserving self as required', () => {
        const g = model([
            me(),
            person('required@example.com', busyAt(at(7, 8), at(7, 9))),
            person('optional@example.com', busyAt(at(7, 9), at(7, 10))),
        ]);
        const opts = smartOptions(g, 30, now, search({}, ['OPTIONAL@example.com']), 100);
        expect(opts.some((o) => o.start === at(7, 8))).toBe(false);
        const nine = opts.find((o) => o.start === at(7, 9));
        expect(nine).toMatchObject({
            optionalBusy: ['optional@example.com'],
            optionalCount: 1,
            optionalFree: 0,
        });
        expect(opts[0].score).toBeGreaterThan(nine!.score);
        expect(
            smartOptions(
                model([person('me@example.com', () => '2', true)]),
                30,
                now,
                search({}, ['me@example.com']),
            ),
        ).toEqual([]);
    });

    it('flags uncertain mandatory and optional calendars; strict mode excludes only mandatory unknown', () => {
        const g = model([
            me(),
            person('required@example.com', busyAt(at(7, 8), at(7, 9), '4')),
            person('optional@example.com', () => '4'),
        ]);
        const prefs = search({}, ['optional@example.com']);
        const options = smartOptions(g, 30, now, prefs, 100);
        expect(options.find((o) => o.start === at(7, 8))).toMatchObject({
            unknown: ['required@example.com'],
            optionalUnknown: ['optional@example.com'],
        });
        const strict = smartOptions(
            g,
            30,
            now,
            search({ strictRequired: true }, ['optional@example.com']),
            100,
        );
        expect(strict.some((o) => o.start === at(7, 8))).toBe(false);
        expect(strict.some((o) => o.optionalUnknown.includes('optional@example.com'))).toBe(true);
        expect(
            smartOptions(
                model([person('me@example.com', () => '4', true), person('optional@example.com')]),
                30,
                now,
                prefs,
            ),
        ).toEqual([]);
    });

    it('keeps mandatory free times above tentative and unknown times regardless of optional score', () => {
        const cutoff = at(7, 10);
        const g = model([
            me(),
            person('r@example.com', (time) => (time < cutoff ? '1' : '0')),
            person('o@example.com', (time) => (time < cutoff ? '0' : '2')),
        ]);
        const opts = smartOptions(g, 30, now, search({}, ['o@example.com']), 100);
        expect(opts[0].start).toBeGreaterThanOrEqual(cutoff);
        expect(opts[0].score).toBeGreaterThanOrEqual(60);
        expect(opts.find((o) => o.start === at(7, 8))?.score).toBeLessThan(60);
    });
});

describe('time constraints and precision', () => {
    it('checks buffers outside the visible workday and on both sides of the meeting', () => {
        const g = model(
            [
                me(),
                person('r@example.com', (time) =>
                    (time >= at(7, 8, 30) && time < at(7, 9)) ||
                    (time >= at(7, 17) && time < at(7, 17, 30))
                        ? '2'
                        : '0',
                ),
            ],
            { workdayStartHour: 9, workdayEndHour: 17 },
        );
        const plain = smartOptions(g, 30, now, search({ avoidLunch: false }), 100);
        expect(plain.some((o) => o.start === at(7, 9))).toBe(true);
        expect(plain.some((o) => o.start === at(7, 16, 30))).toBe(true);
        const buffered = smartOptions(
            g,
            30,
            now,
            search({ avoidLunch: false, bufferMinutes: 5 }),
            100,
        );
        expect(buffered.some((o) => o.start === at(7, 9))).toBe(false);
        expect(buffered.some((o) => o.start === at(7, 16, 30))).toBe(false);
        expect(buffered.some((o) => o.start === at(7, 9, 30))).toBe(true);
    });

    it('uses the exact requested duration and conservatively checks all intersecting cells', () => {
        const g = model([me(), person('r@example.com', busyAt(at(7, 11), at(7, 12)))], {
            workdayStartHour: 10,
            workdayEndHour: 12,
        });
        const opts = smartOptions(g, 45, now, search({ bufferMinutes: 10 }), 100);
        expect(opts.find((o) => o.start === at(7, 10))).toMatchObject({ end: at(7, 10, 45) });
        expect(opts.some((o) => o.start === at(7, 10, 30))).toBe(false);
        expect(smartOptions(g, 241, now, search())).toEqual([]);
        expect(smartOptions(g, 15.5, now, search())).toEqual([]);
    });

    it('uses custom and afternoon preferences as ranking, and can exclude or allow lunch', () => {
        const g = model([me()]);
        const custom = smartOptions(
            g,
            30,
            now,
            search({ preferredTime: 'custom', preferredStart: 10 * 60, preferredEnd: 11 * 60 }),
        );
        expect(custom[0]).toMatchObject({ start: at(7, 10), preferred: true });
        const afternoon = smartOptions(g, 60, now, search({ preferredTime: 'afternoon' }));
        expect(new Date(afternoon[0].start).getHours()).toBeGreaterThanOrEqual(13);
        const all = smartOptions(g, 30, now, search(), 100);
        expect(all.every((o) => !o.overLunch)).toBe(true);
        const lunch = smartOptions(g, 30, now, search({ avoidLunch: false }), 100);
        expect(lunch.some((o) => o.overLunch)).toBe(true);
        expect(
            smartOptions(
                g,
                30,
                now,
                search({ preferredTime: 'custom', preferredStart: 700, preferredEnd: 600 }),
            ),
        ).toEqual([]);
    });

    it('protects exact local focus intervals without overriding real Exchange busy slots', () => {
        const focus: CalendarEvent = {
            id: 'focus',
            title: 'Focus Time',
            start: new Date(at(7, 9)).toISOString(),
            end: new Date(at(7, 10)).toISOString(),
            isAllDay: false,
            isCancelled: false,
            isOrganizer: true,
            responseType: 'organizer',
            platform: 'generic',
            categories: [],
            isRecurring: false,
        };
        const g = model([me()]);
        expect(
            smartOptions(g, 30, now, search({}, [], [focus]), 100).some(
                (o) => o.start === at(7, 9),
            ),
        ).toBe(false);
        expect(
            smartOptions(g, 30, now, search({ protectFocus: false }, [], [focus]), 100).some(
                (o) => o.start === at(7, 9),
            ),
        ).toBe(true);
        const busy = model([person('me@example.com', busyAt(at(7, 9), at(7, 10)), true)]);
        expect(
            smartOptions(busy, 30, now, search({ protectFocus: false }, [], [focus]), 100).some(
                (o) => o.start === at(7, 9),
            ),
        ).toBe(false);
    });

    it('never offers past, overlapping, or out-of-workday options and keeps scores bounded and ordered', () => {
        const g = model([me()], { workdayStartHour: 8, workdayEndHour: 11 });
        const latest = new Date(at(7, 8, 5));
        const list = smartOptions(g, 75, latest, search({ avoidLunch: false }), 20);
        expect(list.length).toBeGreaterThan(0);
        for (const o of list) {
            expect(o.start).toBeGreaterThanOrEqual(latest.getTime());
            expect(new Date(o.end).getHours()).toBeLessThanOrEqual(11);
            expect(o.score).toBeGreaterThanOrEqual(0);
            expect(o.score).toBeLessThanOrEqual(100);
            expect(list.filter((p) => p !== o && o.start < p.end && p.start < o.end)).toEqual([]);
        }
        expect(list.map((o) => o.score)).toEqual(
            list.map((o) => o.score).toSorted((a, b) => b - a),
        );
    });
});

it('moves duplicate addresses between roles and caps the combined list', () => {
    expect(
        assignAttendeeRole(
            { required: ['a@example.com'], optional: ['B@example.com'] },
            'required',
            ['b@example.com'],
        ),
    ).toEqual({ required: ['a@example.com', 'b@example.com'], optional: [] });
    const max = Array.from({ length: 20 }, (_, i) => `u${i}@example.com`);
    expect(
        assignAttendeeRole({ required: max, optional: [] }, 'optional', ['new@example.com']),
    ).toBeNull();
    expect(
        assignAttendeeRole({ required: max, optional: [] }, 'optional', [max[0]])?.optional,
    ).toEqual([max[0]]);
});

it('opens a draft preserving required and optional lists, with no duplicates', () => {
    const option = smartOptions(model([me()]), 45, now, search())[0];
    const draft = smartMeetingPrefill(
        option,
        ['a@example.com'],
        ['A@example.com', 'b@example.com'],
    );
    expect(parseCreatePrefill(draft)).toEqual({
        start: new Date(option.start).toISOString(),
        end: new Date(option.end).toISOString(),
        attendees: ['a@example.com'],
        optional: ['b@example.com'],
    });
});

it('rejects requests in privacy mode before contacting Exchange', async () => {
    const h = ipcHarness(true);
    await h.call('setPrivacyMode', true);
    await expect(
        h.call('getAvailability', {
            emails: ['a@example.com'],
            start: week.start.toISOString(),
            end: week.end.toISOString(),
        }),
    ).rejects.toThrow();
    expect(h.requests()).toBe(0);
});
