import { blocksMeeting } from './conflicts';
import { isEffectivelyCancelled } from './events';
import { seriesKey } from './invitation-groups';
import { type CalendarEvent } from './types';

function countBefore(sorted: number[], time: number) {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (sorted[mid] < time) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

// Count half-open intersections without materializing the list of matching meetings.
function busyIndex(events: CalendarEvent[]) {
    const starts: number[] = [];
    const ends: number[] = [];
    for (const e of events) {
        if (!blocksMeeting(e)) continue;
        const start = Date.parse(e.start);
        const end = Date.parse(e.end);
        if (!(end > start)) continue;
        starts.push(start);
        ends.push(end);
    }
    starts.sort((a, b) => a - b);
    ends.sort((a, b) => a - b);
    return (start: number, end: number) => countBefore(starts, end) - countBefore(ends, start + 1);
}

/** Build once per snapshot. Only an opened meeting card needs the actual conflicting events. */
export function invitationIndex(events: CalendarEvent[]) {
    const all = busyIndex(events);
    const series = new Map<string, CalendarEvent[]>();
    for (const e of events) {
        const key = seriesKey(e);
        if (!key) continue;
        const group = series.get(key);
        if (group) group.push(e);
        else series.set(key, [e]);
    }
    const counts = new Map<string, ReturnType<typeof busyIndex>>();
    function overlaps(event: CalendarEvent) {
        if (event.isAllDay || isEffectivelyCancelled(event)) return false;
        const start = Date.parse(event.start);
        const end = Date.parse(event.end);
        if (!(end > start)) return false;
        const key = seriesKey(event);
        if (!key) return all(start, end) > Number(blocksMeeting(event));
        let own = counts.get(key);
        if (!own) {
            own = busyIndex(series.get(key) ?? []);
            counts.set(key, own);
        }
        return all(start, end) > own(start, end);
    }
    function summary(event: CalendarEvent, now: Date) {
        const key = seriesKey(event);
        if (!key || isEffectivelyCancelled(event)) return;
        let total = 0;
        let conflicts = 0;
        for (const e of series.get(key) ?? []) {
            if (
                e.isAllDay ||
                e.responseType === 'declined' ||
                isEffectivelyCancelled(e) ||
                Date.parse(e.end) <= now.getTime()
            )
                continue;
            total += 1;
            if (overlaps(e)) conflicts += 1;
        }
        return total ? { total, conflicts } : undefined;
    }
    return { overlaps, summary };
}
