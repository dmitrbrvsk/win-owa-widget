import { emailKey } from './email';
import { isEffectivelyCancelled } from './events';
import { busySpans } from './free-time';
import { canSuggestFocus } from './productivity';
import { confirmedSlots } from './slot-watch';
import { type AvailabilityResult, type CalendarEvent, type Snapshot } from './types';

export interface DirectoryCard {
    name?: string;
    title?: string;
    department?: string;
    office?: string;
    manager?: string;
    reports: string[];
    peers: string[];
    chain: string[];
    partial: boolean;
}

export function colleagueSlot(
    snap: Snapshot,
    email: string,
    result: AvailabilityResult,
    now: Date,
) {
    const { settings, events } = snap;
    const sources = snap.accounts?.length ? snap.accounts : [snap.sync];
    const starts = confirmedSlots(
        {
            start: result.start,
            end: result.end,
            emails: [email],
            minutes: 30,
            from: settings.workdayStartHour,
            until: settings.workdayEndHour,
            weekends: false,
            skipLunch: false,
            buffer: 0,
        },
        result,
        now,
    );
    return starts.find((t) => {
        const day = new Date(t);
        if (
            sources.some(
                (sync) => !canSuggestFocus(day, now, sync, snap.demo, settings.syncIntervalMinutes),
            )
        )
            return false;
        return busySpans(events, day).every((g) => !(g.start < t + 1_800_000) || !(g.end > t));
    });
}

export function sharedCandidates(snap: Snapshot, now: Date) {
    return snap.events
        .filter(
            (e) =>
                (!e.accountId || e.accountId === snap.primaryAccountId) &&
                !isEffectivelyCancelled(e) &&
                e.responseType !== 'declined',
        )
        .toSorted(
            (a, b) => Math.abs(Date.parse(a.start) - +now) - Math.abs(Date.parse(b.start) - +now),
        );
}

export async function together(
    events: CalendarEvent[],
    email: string,
    check: (e: CalendarEvent) => Promise<string[]>,
    active: () => boolean,
) {
    const matches: CalendarEvent[] = [];
    let failed = 0;
    let checked = 0;
    for (const event of events) {
        if (!active()) break;
        if (event.organizerEmail && emailKey(event.organizerEmail) === emailKey(email)) {
            checked += 1;
            matches.push(event);
        } else if (checked < 30) {
            checked += 1;
            try {
                // eslint-disable-next-line no-await-in-loop -- the search API permits one in-flight request
                const addresses = await check(event);
                if (addresses.some((a) => emailKey(a) === emailKey(email))) matches.push(event);
            } catch {
                failed += 1;
            }
        }
    }
    return { matches, failed, checked, total: events.length };
}
