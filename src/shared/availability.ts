// Free time search: the week grid (people x 30-minute slots) and the "best options" ranking.
// Pure functions shared by the window and the tests; every loop is bounded by the slot and people
// counts, which the main process caps (20 people, a window of at most 14 days).
import {
    localCalendarRange,
    MAX_EVENTS_PER_PERSON,
    MAX_SUBJECT,
    SLOT_MINUTES,
    SLOT_MS,
    slotCount,
    statusOfDigit,
} from './availability-slots';
import { displayTitle, isEffectivelyCancelled } from './events';
import { oneLine } from './text';
import {
    type AvailabilityEvent,
    type AvailabilityStatus,
    type CalendarEvent,
    type PersonAvailability,
} from './types';

export {
    SLOT_MINUTES,
    MAX_PEOPLE,
    MAX_DIGITS,
    MAX_RANGE_DAYS,
    MAX_EVENTS_PER_PERSON,
    MAX_SUBJECT,
    DURATIONS,
    localCalendarRange,
    LUNCH,
    statusOfDigit,
    digitOfStatus,
    weekStart,
    firstOpenWeek,
    weekWindow,
    slotCount,
} from './availability-slots';
export { type TimeOption, bestOptions, selectTimeOptions } from './availability-ranking';

// ---------- The grid ----------

export interface GridSlot {
    /** Local start and end, ms since the epoch. */
    start: number;
    end: number;
    /** Position of this slot's character in the digit strings of the answer. */
    digit: number;
    /** Index into `days`. */
    day: number;
}

export interface GridDay {
    /** Local midnight, ms. */
    date: number;
    weekend: boolean;
    /** The slots of this day are `slots[first .. first + count)`. */
    first: number;
    count: number;
}

export interface GridPerson {
    email: string;
    self: boolean;
    failed: boolean;
    /** One status per slot of the grid. */
    cells: AvailabilityStatus[];
    /** Full response including non-working hours, needed for conservative buffer checks. */
    fullDigits: string;
    /** The subject of the meeting that makes the slot busy, when the server told. */
    notes: Array<string | undefined>;
}

export interface AvailabilityGrid {
    windowStart: number;
    windowEnd: number;
    slotMinutes: number;
    slots: GridSlot[];
    days: GridDay[];
    people: GridPerson[];
}

export interface GridPersonInput extends PersonAvailability {
    self?: boolean;
}

export interface GridOptions {
    /** Hours the grid shows (the workday): 0–23 and 1–24, start before end. */
    workdayStartHour: number;
    workdayEndHour: number;
    /** Saturday and Sunday are left out unless asked for. */
    showWeekends: boolean;
}

const rank = (s: AvailabilityStatus) => ({ free: 0, tentative: 1, busy: 2, oof: 3, nodata: 4 })[s];

/**
 * The subject to show for each character of the answer: of the meetings that cover it, the one
 * that decides its status (the highest-ranking one) and has a subject.
 */
function subjectsByDigit(
    events: readonly AvailabilityEvent[] | undefined,
    windowStart: number,
    n: number,
    slotMs: number,
): Array<string | undefined> {
    const out: Array<string | undefined> = Array.from<string | undefined>({ length: n });
    if (!events) return out;
    const best: number[] = Array.from({ length: n }, () => -1);
    for (const e of events.slice(0, MAX_EVENTS_PER_PERSON)) {
        if (!e.subject || e.status === 'free' || e.status === 'nodata') continue;
        const s = Date.parse(e.start);
        const f = Date.parse(e.end);
        if (Number.isNaN(s) || Number.isNaN(f) || f <= s) continue;
        const from = Math.max(0, Math.floor((s - windowStart) / slotMs));
        const to = Math.min(n, Math.ceil((f - windowStart) / slotMs));
        const r = rank(e.status);
        for (let i = from; i < to; i++) {
            if (r > best[i]) {
                best[i] = r;
                out[i] = e.subject;
            }
        }
    }
    return out;
}

/**
 * The slots of the window that fall in the workday (and on a weekday, unless weekends are shown),
 * grouped by day, and each person's status in each of them.
 */
export function buildGrid(
    windowStart: number,
    windowEnd: number,
    people: readonly GridPersonInput[],
    opts: GridOptions,
    slotMinutes = SLOT_MINUTES,
): AvailabilityGrid {
    const slotMs = slotMinutes * 60_000;
    const n = slotCount(windowStart, windowEnd, slotMinutes);
    const fromMin = Math.max(0, Math.min(23, Math.round(opts.workdayStartHour))) * 60;
    const toMin = Math.max(fromMin + 60, Math.min(24, Math.round(opts.workdayEndHour)) * 60);

    const slots: GridSlot[] = [];
    const days: GridDay[] = [];
    for (let i = 0; i < n; i++) {
        const start = windowStart + i * slotMs;
        const d = new Date(start);
        const weekday = d.getDay();
        const weekend = weekday === 0 || weekday === 6;
        if (weekend && !opts.showWeekends) continue;
        const minutes = d.getHours() * 60 + d.getMinutes();
        if (minutes < fromMin || minutes >= toMin) continue;
        const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        let day = days.length - 1;
        if (day < 0 || days[day].date !== midnight) {
            days.push({ date: midnight, weekend, first: slots.length, count: 0 });
            day = days.length - 1;
        }
        days[day].count += 1;
        slots.push({ start, end: start + slotMs, digit: i, day });
    }

    const grid: GridPerson[] = people.map((p) => {
        const subjects = subjectsByDigit(p.events, windowStart, n, slotMs);
        const failed = p.failed === true;
        const cells = slots.map((s) => (failed ? 'nodata' : statusOfDigit(p.digits[s.digit])));
        const notes = slots.map((s, k) =>
            cells[k] === 'free' || cells[k] === 'nodata' ? undefined : subjects[s.digit],
        );
        return {
            email: p.email,
            self: p.self === true,
            failed,
            cells,
            notes,
            fullDigits: failed ? '' : p.digits,
        };
    });
    return { windowStart, windowEnd, slotMinutes, slots, days, people: grid };
}

// ---------- "Me" from the calendar the widget already has ----------

function blockingStatus(e: CalendarEvent): AvailabilityStatus | undefined {
    if (
        (e.isAllDay && e.showAs === undefined) ||
        e.showAs === 'free' ||
        isEffectivelyCancelled(e) ||
        e.responseType === 'declined'
    )
        return undefined;
    return (
        e.showAs ??
        (e.responseType === 'accepted' || e.responseType === 'organizer' ? 'busy' : 'tentative')
    );
}

/**
 * The signed-in user's own availability read from the meetings the widget synced, for when the
 * server's free/busy for the own mailbox is not available (the address is not known). Accepted and
 * organised meetings are busy; tentative and unanswered ones are tentative; declined, cancelled and
 * all-day meetings do not block (Exchange shows all-day entries as free by default). Outside the
 * synced range nothing is known.
 */
export function availabilityFromEvents(
    events: readonly CalendarEvent[],
    windowStart: number,
    windowEnd: number,
    now: Date,
    email: string,
): PersonAvailability {
    const n = slotCount(windowStart, windowEnd);
    const { start, end } = localCalendarRange(now);
    const coverFrom = start.getTime();
    const coverTo = end.getTime();
    const rankOf = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        const s = windowStart + i * SLOT_MS;
        rankOf[i] = s >= coverFrom && s + SLOT_MS <= coverTo ? 0 : 4;
    }
    const out: AvailabilityEvent[] = [];
    for (const e of events) {
        const status = blockingStatus(e);
        if (status === undefined) continue;
        const s = Date.parse(e.start);
        const f = Date.parse(e.end);
        if (Number.isNaN(s) || Number.isNaN(f) || f <= s || f <= windowStart || s >= windowEnd)
            continue;
        const r = rank(status);
        const from = Math.max(0, Math.floor((s - windowStart) / SLOT_MS));
        const to = Math.min(n, Math.ceil((f - windowStart) / SLOT_MS));
        for (let i = from; i < to; i++) if (rankOf[i] !== 4 && r > rankOf[i]) rankOf[i] = r;
        if (out.length < MAX_EVENTS_PER_PERSON)
            out.push({
                start: new Date(s).toISOString(),
                end: new Date(f).toISOString(),
                status,
                subject: oneLine(displayTitle(e), MAX_SUBJECT) || undefined,
            });
    }
    return { email, digits: Array.from(rankOf, String).join(''), events: out };
}
