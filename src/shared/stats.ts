// "Meeting statistics": how much time meetings take over a period and with whom it is spent.
// Pure, like the rest of src/shared — no Electron, no React — so every number below is testable.
// One pass per event plus one sort of the timed ones: no meeting is ever compared with every
// other, which is what keeps a period of a few thousand meetings instant.
import { isEffectivelyCancelled } from './events';
import {
    buildDays,
    dayAt,
    HOUR_MS,
    overlapMs,
    type StatsDay,
    type StatsPeriod,
    type StatsWorkday,
} from './statsPeriod';
import { oneLine } from './text';
import { type CalendarEvent, type MeetingPlatform } from './types';

export {
    STATS_PERIODS,
    type StatsPeriodKind,
    MAX_STATS_DAYS,
    type StatsPeriod,
    statsPeriod,
    type StatsDay,
    type StatsWorkday,
} from './statsPeriod';

/** A stranger's display name ends up in the ranking: one line, and no longer than a name is. */
export const MAX_PERSON_NAME = 120;

export interface PersonStat {
    /** What the counting goes by: the organizer's address when the server gave one, else the name. */
    key: string;
    name: string;
    hours: number;
    meetings: number;
}

/** A meeting with no link anywhere is "none": it happens in a room, or nowhere in particular. */
export type StatsPlatform = MeetingPlatform | 'none';

export interface PlatformStat {
    platform: StatsPlatform;
    hours: number;
    meetings: number;
}

export type StatsResponse = 'accepted' | 'tentative' | 'organizer' | 'notResponded';

export interface ResponseStat {
    response: StatsResponse;
    hours: number;
    meetings: number;
}

export interface MeetingStats {
    period: StatsPeriod;
    /** Timed meetings counted; all-day entries are not meetings here (see `allDayMeetings`). */
    meetings: number;
    /** Hours summed per meeting: two meetings at the same time count twice, as the day bars do. */
    hours: number;
    /** Hours actually occupied: overlapping meetings are merged, so this is time, not workload. */
    busyHours: number;
    /** Working hours the period holds, from the settings and the weekdays in it. */
    workHours: number;
    /** Of `busyHours`, the part that falls inside working hours. */
    busyWorkHours: number;
    /** `busyWorkHours` / `workHours`; 0 when the period has no working hours at all. */
    shareOfWork: number;
    freeWorkHours: number;
    /** Average length of one counted meeting, in minutes; 0 when there are none. */
    avgMinutes: number;
    /** The day with the most meeting hours, or null when the period holds no meeting hours. */
    longestDay: StatsDay | null;
    /** Meetings that begin at the very moment another one ends. */
    backToBack: number;
    allDayMeetings: number;
    /** Day slots all-day entries cover (one entry over three days of the period counts three). */
    allDayDays: number;
    /**
     * The person's own meetings. They have no other organizer to credit, and the calendar view
     * carries no attendees, so they are counted here instead of in `people`.
     */
    ownMeetings: number;
    ownHours: number;
    days: StatsDay[];
    /** Most hours first; ties go by the number of meetings and then by name, so the order never wobbles. */
    people: PersonStat[];
    platforms: PlatformStat[];
    responses: ResponseStat[];
}

const responseOf = (e: CalendarEvent): StatsResponse => {
    if (e.isOrganizer || e.responseType === 'organizer') return 'organizer';
    if (e.responseType === 'accepted') return 'accepted';
    if (e.responseType === 'tentative') return 'tentative';
    return 'notResponded';
};

/** Where the meeting happens: the platform of its link, or "none" when it has no link at all. */
const platformOf = (e: CalendarEvent): StatsPlatform => (e.joinUrl ? e.platform : 'none');

function bump<K, V extends { hours: number; meetings: number }>(
    map: Map<K, V>,
    key: K,
    make: () => V,
    hours: number,
) {
    const row = map.get(key) ?? make();
    row.hours += hours;
    row.meetings += 1;
    map.set(key, row);
}

function occupiedTime(
    spans: ReadonlyArray<{ start: number; end: number }>,
    bounds: ReturnType<typeof buildDays>['bounds'],
) {
    // Occupied time: the spans merged, so two meetings in the same hour do not spend it twice.
    const sortedSpans = spans.toSorted((a, b) => a.start - b.start);
    let busyHours = 0;
    let busyWorkHours = 0;
    let runStart = -1;
    let runEnd = -1;
    const closeRun = () => {
        if (runStart < 0) return;
        busyHours += (runEnd - runStart) / HOUR_MS;
        for (let i = dayAt(bounds, runStart); i < bounds.length && bounds[i].start < runEnd; i++) {
            busyWorkHours +=
                overlapMs(runStart, runEnd, bounds[i].workStart, bounds[i].workEnd) / HOUR_MS;
        }
    };
    for (const span of sortedSpans) {
        if (runStart < 0 || span.start > runEnd) {
            closeRun();
            runStart = span.start;
            runEnd = span.end;
        } else if (span.end > runEnd) {
            runEnd = span.end;
        }
    }
    closeRun();

    return { busyHours, busyWorkHours };
}

function meetingInPeriod(e: CalendarEvent, period: StatsPeriod) {
    if (isEffectivelyCancelled(e) || e.responseType === 'declined') return null;
    const s = Date.parse(e.start);
    const f = Date.parse(e.end);
    if (Number.isNaN(s) || Number.isNaN(f) || f <= s) return null;
    const from = Math.max(s, period.start);
    const to = Math.min(f, period.end);
    if (to <= from) return null;

    return { from, to };
}

/**
 * Everything the statistics window shows, from the meetings of one period.
 *
 * What is left out: meetings that are cancelled (by the flag or by Exchange's "Отменено:" prefix)
 * and ones the person declined — they took no time — and timed entries shown as free. A meeting id that repeats (a cached list and a
 * fresh answer can both hold it) is counted once. All-day entries count as days, never as hours, so
 * a week of duty does not read as 168 hours in meetings. A meeting that crosses midnight or sticks
 * out of the period contributes only its overlapping part, and to each day only that day's share.
 */
export function meetingStats(
    events: readonly CalendarEvent[],
    period: StatsPeriod,
    workday: StatsWorkday,
): MeetingStats {
    const { days, bounds } = buildDays(period, workday);
    const seen = new Set<string>();
    const people = new Map<string, PersonStat>();
    const platforms = new Map<StatsPlatform, PlatformStat>();
    const responses = new Map<StatsResponse, ResponseStat>();
    /** Clipped spans of the counted meetings, for the back-to-back count and the occupied time. */
    const spans: Array<{ start: number; end: number }> = [];
    let meetings = 0;
    let hours = 0;
    let allDayMeetings = 0;
    let allDayDays = 0;
    let ownMeetings = 0;
    let ownHours = 0;

    for (const e of events) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        const span = meetingInPeriod(e, period);
        if (!span) continue;
        const { from, to } = span;

        if (e.isAllDay) {
            allDayMeetings += 1;
            for (let i = dayAt(bounds, from); i < bounds.length && bounds[i].start < to; i++) {
                if (overlapMs(from, to, bounds[i].start, bounds[i].end) > 0) {
                    days[i].allDay += 1;
                    allDayDays += 1;
                }
            }
            continue;
        }

        // Shown as free: it takes no time, exactly as Meeting Insights counts it.
        if (e.showAs === 'free') continue;

        const h = (to - from) / HOUR_MS;
        meetings += 1;
        hours += h;
        spans.push({ start: from, end: to });
        for (let i = dayAt(bounds, from); i < bounds.length && bounds[i].start < to; i++) {
            const ms = overlapMs(from, to, bounds[i].start, bounds[i].end);
            if (ms > 0) {
                days[i].hours += ms / HOUR_MS;
                days[i].meetings += 1;
            }
        }

        const platform = platformOf(e);
        const response = responseOf(e);
        bump(platforms, platform, () => ({ platform, hours: 0, meetings: 0 }), h);
        bump(responses, response, () => ({ response, hours: 0, meetings: 0 }), h);

        // The calendar view carries the organizer, not the attendees: a meeting of the person's own has
        // nobody else to credit, so it is counted apart rather than credited to themselves.
        if (response === 'organizer') {
            ownMeetings += 1;
            ownHours += h;
        } else {
            const name = oneLine(e.organizer ?? '', MAX_PERSON_NAME);
            const key = e.organizerEmail ? e.organizerEmail.toLowerCase() : name.toLowerCase();
            if (key)
                bump(people, key, () => ({ key, name: name || key, hours: 0, meetings: 0 }), h);
        }
    }

    const { busyHours, busyWorkHours } = occupiedTime(spans, bounds);

    // A meeting that begins the moment another ends. The ends are looked up in a set, so neither the
    // order of the list nor meetings that overlap can hide a pair.
    const ends = new Set(spans.map((t) => t.end));
    const backToBack = spans.reduce((n, t) => n + (ends.has(t.start) ? 1 : 0), 0);

    const workHours = days.reduce((a, d) => a + d.workHours, 0);
    const longest = days.reduce<StatsDay | null>(
        (best, d) => (d.hours > 0 && (!best || d.hours > best.hours) ? d : best),
        null,
    );

    return {
        period,
        meetings,
        hours,
        busyHours,
        workHours,
        busyWorkHours,
        // An empty period divides by nothing: the share is simply zero.
        shareOfWork: workHours > 0 ? Math.min(1, busyWorkHours / workHours) : 0,
        freeWorkHours: Math.max(0, workHours - busyWorkHours),
        avgMinutes: meetings > 0 ? (hours * 60) / meetings : 0,
        longestDay: longest,
        backToBack,
        allDayMeetings,
        allDayDays,
        ownMeetings,
        ownHours,
        days,
        people: [...people.values()].toSorted(
            (a, b) => b.hours - a.hours || b.meetings - a.meetings || compareNames(a.name, b.name),
        ),
        platforms: [...platforms.values()].toSorted(
            (a, b) =>
                b.hours - a.hours || b.meetings - a.meetings || (a.platform < b.platform ? -1 : 1),
        ),
        responses: [...responses.values()].toSorted(
            (a, b) =>
                b.hours - a.hours || b.meetings - a.meetings || (a.response < b.response ? -1 : 1),
        ),
    };
}

function compareNames(a: string, b: string): number {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
}
