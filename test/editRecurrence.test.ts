import { describe, expect, it } from 'vitest';

import { recurrenceXml } from '../src/main/owa/ews-meeting';
import { MAX_OCCURRENCES, parseEditMeeting, parseRecurrence } from '../src/shared/validate';

import { NOW } from './editMeetingFixtures';

describe('how often a meeting repeats', () => {
    const start = '2026-10-08T07:00:00.000Z'; // a Thursday in Moscow, where the tests run

    it('is a daily pattern for every day and a weekly one over Mon-Fri for working days', () => {
        expect(recurrenceXml({ kind: 'daily', end: { kind: 'count', count: 5 } }, start)).toContain(
            '<t:DailyRecurrence><t:Interval>1</t:Interval></t:DailyRecurrence>',
        );
        const weekdays = recurrenceXml(
            { kind: 'weekdays', end: { kind: 'count', count: 5 } },
            start,
        );
        expect(weekdays).toContain(
            '<t:DaysOfWeek>Monday Tuesday Wednesday Thursday Friday</t:DaysOfWeek>',
        );
        expect(weekdays).not.toContain('DailyRecurrence'); // a daily pattern would also book Saturday and Sunday
    });

    it('repeats weekly on the day the meeting starts, every week or every second one', () => {
        expect(
            recurrenceXml({ kind: 'weekly', end: { kind: 'count', count: 3 } }, start),
        ).toContain(
            '<t:WeeklyRecurrence><t:Interval>1</t:Interval><t:DaysOfWeek>Thursday</t:DaysOfWeek>',
        );
        expect(
            recurrenceXml({ kind: 'biweekly', end: { kind: 'count', count: 3 } }, start),
        ).toContain('<t:Interval>2</t:Interval>');
    });

    it('carries the end as a count or as a date', () => {
        expect(recurrenceXml({ kind: 'daily', end: { kind: 'count', count: 7 } }, start)).toContain(
            '<t:NumberOfOccurrences>7</t:NumberOfOccurrences>',
        );
        expect(
            recurrenceXml({ kind: 'daily', end: { kind: 'until', date: '2026-12-01' } }, start),
        ).toContain('<t:EndDate>2026-12-01</t:EndDate>');
    });

    it('is nothing at all when the meeting does not repeat', () => {
        expect(recurrenceXml({ kind: 'none' }, start)).toBe('');
        expect(recurrenceXml(undefined, start)).toBe('');
        expect(recurrenceXml({ kind: 'weekly' }, start)).toBe(''); // no end: not a series
    });
});

describe('a series is bounded before it is sent', () => {
    const startMs = Date.parse('2026-10-08T07:00:00.000Z');

    it('needs an end', () => {
        expect(() => parseRecurrence({ kind: 'weekly' }, startMs, NOW)).toThrow(/окончание/i);
        expect(parseRecurrence(undefined, startMs, NOW)).toEqual({ kind: 'none' });
        expect(parseRecurrence({ kind: 'nonsense' }, startMs, NOW)).toEqual({ kind: 'none' });
    });

    it('refuses more occurrences than a person would ever check', () => {
        expect(
            parseRecurrence(
                { kind: 'daily', end: { kind: 'count', count: MAX_OCCURRENCES } },
                startMs,
                NOW,
            ).end,
        ).toEqual({ kind: 'count', count: MAX_OCCURRENCES });
        expect(() =>
            parseRecurrence(
                { kind: 'daily', end: { kind: 'count', count: MAX_OCCURRENCES + 1 } },
                startMs,
                NOW,
            ),
        ).toThrow();
        expect(() =>
            parseRecurrence({ kind: 'daily', end: { kind: 'count', count: 500 } }, startMs, NOW),
        ).toThrow();
        expect(() =>
            parseRecurrence({ kind: 'daily', end: { kind: 'count', count: 0 } }, startMs, NOW),
        ).toThrow();
        expect(() =>
            parseRecurrence({ kind: 'daily', end: { kind: 'count', count: 2.5 } }, startMs, NOW),
        ).toThrow();
    });

    it('refuses an end date that is nonsense, in the past or beyond two years', () => {
        expect(() =>
            parseRecurrence(
                { kind: 'weekly', end: { kind: 'until', date: 'завтра' } },
                startMs,
                NOW,
            ),
        ).toThrow();
        expect(() =>
            parseRecurrence(
                { kind: 'weekly', end: { kind: 'until', date: '2026-10-01' } },
                startMs,
                NOW,
            ),
        ).toThrow(/раньше/);
        expect(() =>
            parseRecurrence(
                { kind: 'weekly', end: { kind: 'until', date: '2030-01-01' } },
                startMs,
                NOW,
            ),
        ).toThrow(/двух лет/);
        expect(
            parseRecurrence(
                { kind: 'weekly', end: { kind: 'until', date: '2026-12-31' } },
                startMs,
                NOW,
            ).kind,
        ).toBe('weekly');
    });
});

describe('a change is validated like a new meeting, plus its id', () => {
    const input = (over: Record<string, unknown> = {}) => ({
        id: 'AAMk1',
        title: 'Синк',
        start: '2026-10-08T07:00:00.000Z',
        end: '2026-10-08T07:30:00.000Z',
        requiredAttendees: ['a@example.com'],
        ...over,
    });

    it('keeps the id and rebuilds everything else', () => {
        const m = parseEditMeeting(input({ title: '  Синк  ' }), NOW);
        expect(m.id).toBe('AAMk1');
        expect(m.title).toBe('Синк');
    });

    it('refuses a missing id and a look-alike address, the way creating does', () => {
        expect(() => parseEditMeeting(input({ id: undefined }), NOW)).toThrow();
        expect(() =>
            // eslint-disable-next-line no-restricted-syntax -- Mixed-script input deliberately tests address spoofing rejection.
            parseEditMeeting(input({ requiredAttendees: ['ivаn@example.com'] }), NOW),
        ).toThrow();
        expect(() => parseEditMeeting('нет', NOW)).toThrow();
    });
});
