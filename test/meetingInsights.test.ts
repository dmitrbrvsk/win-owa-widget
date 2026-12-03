import { describe, expect, it } from 'vitest';

import { meetingInsights, previousStatsPeriod } from '../src/shared/meetingInsights';
import { statsPeriod } from '../src/shared/stats';
import { statsCsv } from '../src/shared/statsCsv';
import { type CalendarEvent } from '../src/shared/types';

import { ipcHarness } from './ipcSecurityHarness';

const work = { workdayStartHour: 9, workdayEndHour: 18 };
const monday = new Date(2026, 11, 7);
const period = statsPeriod('thisWeek', monday);
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).toISOString();
function ev(
    id: string,
    start: string,
    end: string,
    extra: Partial<CalendarEvent> = {},
): CalendarEvent {
    return {
        id,
        title: 'SENSITIVE =HYPERLINK',
        start,
        end,
        isAllDay: false,
        isCancelled: false,
        isOrganizer: false,
        responseType: 'accepted',
        platform: 'generic',
        categories: [],
        isRecurring: false,
        ...extra,
    };
}

describe('Meeting Insights', () => {
    it('compares to the preceding whole calendar month or equal-length week period', () => {
        const m = statsPeriod('thisMonth', new Date(2027, 0, 15));
        const previous = previousStatsPeriod(m);
        expect(new Date(previous.start)).toEqual(new Date(2026, 11, 1));
        expect(new Date(previous.end)).toEqual(new Date(2027, 0, 1));
        const four = statsPeriod('last4Weeks', monday);
        expect(new Date(previousStatsPeriod(four).start)).toEqual(new Date(2026, 9, 19));
        expect(previousStatsPeriod(period).end).toBe(period.start);
    });

    it('uses occupied union for heatmap, focus and outside hours even with overlapping events', () => {
        const a = ev('a', at(7, 9), at(7, 10, 30), { isRecurring: true });
        const b = ev('b', at(7, 10), at(7, 11));
        const outside = ev('outside', at(7, 17, 30), at(7, 19));
        const cancelled = ev('c', at(7, 12), at(7, 16), { isCancelled: true });
        const info = meetingInsights([a, b, a, outside, cancelled], period, work);
        expect(info.recurringMeetings).toBe(1);
        expect(info.recurringMinutes).toBe(90);
        expect(info.singleMeetings).toBe(2);
        expect(info.singleMinutes).toBe(150);
        expect(info.heatmap[0][9]).toBe(100);
        expect(info.heatmap[0][10]).toBe(100);
        expect(info.heatmap[0][17]).toBe(50);
        expect(info.days[0]).toMatchObject({
            meetings: 3,
            scheduledMinutes: 240,
            busyMinutes: 210,
            busyWorkMinutes: 150,
            focusMinutes: 390,
            longestFocusMinutes: 390,
            outsideWorkMinutes: 60,
        });
        expect(info.outsideWorkMinutes).toBe(60);
    });

    it('excludes all-day entries from focus and counts short breaks without counting overlaps', () => {
        const day = ev('oof', at(7, 0), at(8, 0), { isAllDay: true });
        const a = ev('a', at(7, 9), at(7, 10));
        const b = ev('b', at(7, 10, 5), at(7, 11));
        const c = ev('c', at(7, 10, 30), at(7, 11, 30));
        const next = ev('next', at(7, 11, 40), at(7, 12));
        const busy = ev('busy', at(8, 9), at(8, 18));
        const result = meetingInsights([day, a, b, c, next, busy], period, work);
        expect(result.excludedAllDayDays).toBe(1);
        expect(result.daysWithoutFocus).toBe(1);
        expect(result.days[0].focusMinutes).toBe(0);
        expect(result.shortTransitions).toBe(1);
    });

    it('averages heat map across matching weekdays and counts weekend hours outside work', () => {
        const four = statsPeriod('last4Weeks', monday);
        const info = meetingInsights(
            [ev('a', at(7, 9), at(7, 10)), ev('weekend', at(12, 12), at(12, 13))],
            four,
            work,
        );
        expect(info.heatmap[0][9]).toBe(25);
        expect(info.outsideWorkMinutes).toBe(60);
    });

    it('splits events at midnight and exports only numeric daily aggregate data', () => {
        const info = meetingInsights(
            [ev('midnight', at(7, 23), at(8, 1), { isRecurring: true })],
            period,
            work,
        );
        expect(info.recurringMinutes).toBe(120);
        expect(info.days.slice(0, 2).map((d) => d.recurringMinutes)).toEqual([60, 60]);
        const csv = statsCsv(info.days);
        expect(csv).toContain('date,meetings,scheduledMinutes,busyMinutes');
        expect(csv).toContain('2026-12-07,1,60,60');
        expect(csv).not.toContain('SENSITIVE');
        expect(csv).not.toContain('HYPERLINK');
        expect(() => statsCsv([{ ...info.days[0], date: '=HYPERLINK()' }])).toThrow();
        expect(() => statsCsv([{ ...info.days[0], meetings: '=HYPERLINK()' }])).toThrow();
        expect(() => statsCsv([{ ...info.days[0], date: '2026-02-31' }])).toThrow();
    });
});

it('does not expose statistics or export data through IPC in privacy mode', async () => {
    const h = ipcHarness(true);
    await h.call('setPrivacyMode', true);
    await expect(
        h.call('getStatsEvents', {
            start: new Date(period.start).toISOString(),
            end: new Date(period.end).toISOString(),
        }),
    ).rejects.toThrow();
    await expect(
        h.call('exportMeetingStats', meetingInsights([], period, work).days),
    ).rejects.toThrow();
    expect(h.requests()).toBe(0);
});
