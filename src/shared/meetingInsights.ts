import { calendarDateValue } from './calendar';
import { isEffectivelyCancelled } from './events';
import { MAX_STATS_DAYS, type StatsPeriod, type StatsWorkday } from './stats';
import { type CalendarEvent } from './types';

const MINUTE = 60_000;
const FOCUS_MINUTES = 60;
const SHORT_BREAK_MINUTES = 10;
interface Span {
    start: number;
    end: number;
}
interface TimedSpan extends Span {
    recurring: boolean;
}
export interface InsightDay {
    date: string;
    meetings: number;
    scheduledMinutes: number;
    busyMinutes: number;
    workMinutes: number;
    busyWorkMinutes: number;
    outsideWorkMinutes: number;
    focusMinutes: number;
    longestFocusMinutes: number;
    recurringMeetings: number;
    recurringMinutes: number;
    allDay: number;
}
export interface MeetingInsights {
    days: InsightDay[];
    heatmap: number[][];
    recurringMeetings: number;
    recurringMinutes: number;
    singleMeetings: number;
    singleMinutes: number;
    focusMinutes: number;
    longestFocusMinutes: number;
    daysWithoutFocus: number;
    excludedAllDayDays: number;
    outsideWorkMinutes: number;
    shortTransitions: number;
}

export function previousStatsPeriod(period: StatsPeriod): StatsPeriod {
    const start = new Date(period.start);
    const weeks = period.kind === 'last4Weeks' ? 28 : 7;
    const previous =
        period.kind === 'thisMonth' || period.kind === 'lastMonth'
            ? new Date(start.getFullYear(), start.getMonth() - 1, 1)
            : new Date(start.getFullYear(), start.getMonth(), start.getDate() - weeks);
    return { kind: period.kind, start: previous.getTime(), end: period.start };
}

const overlap = (span: Span, from: number, to: number) =>
    Math.max(0, Math.min(span.end, to) - Math.max(span.start, from));
function merge(spans: Span[]): Span[] {
    const merged: Span[] = [];
    for (const span of spans.toSorted((a, b) => a.start - b.start)) {
        const last = merged.at(-1);
        if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
        else merged.push({ ...span });
    }
    return merged;
}

function focusGaps(spans: Span[], start: number, end: number) {
    let cursor = start;
    let total = 0;
    let longest = 0;
    const add = (gap: number) => {
        if (gap < FOCUS_MINUTES * MINUTE) return;
        total += gap;
        longest = Math.max(longest, gap);
    };
    for (const s of spans) {
        if (s.end <= cursor) continue;
        if (s.start >= end) break;
        add(s.start - cursor);
        cursor = Math.max(cursor, Math.min(s.end, end));
    }
    add(end - cursor);
    return { total, longest };
}

function countedSpans(events: readonly CalendarEvent[], period: StatsPeriod) {
    const seen = new Set<string>();
    const timed: TimedSpan[] = [];
    const allDay: Span[] = [];
    for (const e of events) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        if (isEffectivelyCancelled(e) || e.responseType === 'declined' || e.showAs === 'free')
            continue;
        const start = Math.max(Date.parse(e.start), period.start);
        const end = Math.min(Date.parse(e.end), period.end);
        if (!(end > start)) continue;
        if (e.isAllDay) allDay.push({ start, end });
        else timed.push({ start, end, recurring: e.isRecurring });
    }
    return { timed: timed.toSorted((a, b) => a.start - b.start), allDay };
}

/** Occupancy is a union, not the sum of overlapping meetings. Heatmap is average occupied share of
 * each local weekday/hour across the period (DST buckets use their actual length). */
export function meetingInsights(
    events: readonly CalendarEvent[],
    period: StatsPeriod,
    workday: StatsWorkday,
): MeetingInsights {
    const { timed, allDay } = countedSpans(events, period);
    const occupied = merge(timed);
    const days: InsightDay[] = [];
    const heatBusy = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
    const heatTotal = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
    let daysWithoutFocus = 0;
    let excludedAllDayDays = 0;
    const first = new Date(period.start);
    const fromHour = Math.max(0, Math.min(23, Math.round(workday.workdayStartHour)));
    const toHour = Math.max(fromHour + 1, Math.min(24, Math.round(workday.workdayEndHour)));
    for (
        let day = new Date(first.getFullYear(), first.getMonth(), first.getDate());
        day.getTime() < period.end && days.length < MAX_STATS_DAYS;
        day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)
    ) {
        const local = (hour: number) =>
            new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour).getTime();
        const start = Math.max(local(0), period.start);
        const end = Math.min(local(24), period.end);
        const weekday = (day.getDay() + 6) % 7;
        const workStart = Math.max(start, local(fromHour));
        const workEnd = weekday < 5 ? Math.max(workStart, Math.min(end, local(toHour))) : workStart;
        const daySpans = occupied.filter((s) => s.end > start && s.start < end);
        const raw = timed.filter((s) => s.end > start && s.start < end);
        const recurring = raw.filter((s) => s.recurring);
        const allDayCount = allDay.filter((s) => s.end > start && s.start < end).length;
        const total = (spans: Span[], from: number, to: number) =>
            spans.reduce((sum, s) => sum + overlap(s, from, to), 0);
        const busy = total(daySpans, start, end);
        const busyWork = total(daySpans, workStart, workEnd);
        const focus = allDayCount
            ? { total: 0, longest: 0 }
            : focusGaps(daySpans, workStart, workEnd);
        if (workEnd > workStart) {
            if (allDayCount) excludedAllDayDays += 1;
            else if (!focus.longest) daysWithoutFocus += 1;
        }
        for (let h = 0; h < 24; h++) {
            const a = Math.max(start, local(h));
            const b = Math.min(end, local(h + 1));
            if (b <= a) continue;
            heatTotal[weekday][h] += b - a;
            heatBusy[weekday][h] += total(daySpans, a, b);
        }
        const mins = (ms: number) => Math.round(ms / MINUTE);
        days.push({
            date: calendarDateValue(day),
            meetings: raw.length,
            scheduledMinutes: mins(total(raw, start, end)),
            busyMinutes: mins(busy),
            workMinutes: mins(workEnd - workStart),
            busyWorkMinutes: mins(busyWork),
            outsideWorkMinutes: mins(busy - busyWork),
            focusMinutes: mins(focus.total),
            longestFocusMinutes: mins(focus.longest),
            recurringMeetings: recurring.length,
            recurringMinutes: mins(total(recurring, start, end)),
            allDay: allDayCount,
        });
    }
    const recurring = timed.filter((s) => s.recurring);
    const single = timed.filter((s) => !s.recurring);
    const sumMinutes = (spans: Span[]) =>
        Math.round(spans.reduce((sum, s) => sum + s.end - s.start, 0) / MINUTE);
    const sumDay = (field: 'focusMinutes' | 'outsideWorkMinutes') =>
        days.reduce((sum, d) => sum + d[field], 0);
    let shortTransitions = 0;
    let previousEnd = -Infinity;
    for (const s of timed) {
        if (s.start >= previousEnd && s.start - previousEnd < SHORT_BREAK_MINUTES * MINUTE)
            shortTransitions += 1;
        previousEnd = Math.max(previousEnd, s.end);
    }
    return {
        days,
        heatmap: heatBusy.map((row, i) =>
            row.map((ms, h) =>
                heatTotal[i][h] ? Math.min(100, Math.round((ms * 100) / heatTotal[i][h])) : 0,
            ),
        ),
        recurringMeetings: recurring.length,
        recurringMinutes: sumMinutes(recurring),
        singleMeetings: single.length,
        singleMinutes: sumMinutes(single),
        focusMinutes: sumDay('focusMinutes'),
        longestFocusMinutes: Math.max(0, ...days.map((d) => d.longestFocusMinutes)),
        daysWithoutFocus,
        excludedAllDayDays,
        outsideWorkMinutes: sumDay('outsideWorkMinutes'),
        shortTransitions,
    };
}
