// Free slot search over the merged free/busy digits: unknown data never counts as free.
import { type AvailabilityResult } from '../../shared/types';

export interface SlotResult {
    start: string;
    end: string;
}

/** Meetings start on the hour or the half hour, by the clock on the wall. */
function halfHourBefore(time: number): number {
    const date = new Date(time);
    date.setMinutes(date.getMinutes() >= 30 ? 30 : 0, 0, 0);
    return date.getTime();
}

export function nextHalfHour(now: number): number {
    const before = halfHourBefore(now);
    return before === now ? now : before + 30 * 60_000;
}

/** Free/busy comes in steps from the start: asking from 14:10 would offer 14:10, 14:40 and so on. */
export function gridStart(from: number): string {
    return new Date(halfHourBefore(from)).toISOString();
}

/** Where to look when the client names no period. */
export function upcomingWeek(now: number) {
    const from = nextHalfHour(now);
    return { from, to: from + 7 * 86_400_000 };
}

/** Exchange MergedFreeBusy: '0' is free; anything else (tentative, busy, OOF, unknown) is not. */
function slotBusy(digit: string | undefined): boolean {
    return digit !== '0';
}

/**
 * Below this many answered people the answer is incomplete: a person that failed or was not
 * asked could still be busy, so no slot is offered.
 */
function coverageComplete(result: AvailabilityResult): boolean {
    return result.people.length > 0 && result.people.every((person) => person.failed !== true);
}

/** Slots inside [windowStart, windowEnd) of `durationMinutes`, Mon-Fri 09:00-18:00 local time. */
export function findFreeSlots(
    result: AvailabilityResult,
    windowStart: number,
    windowEnd: number,
    durationMinutes: number,
    limit = 20,
): SlotResult[] {
    if (!coverageComplete(result)) return [];
    const slotMs = result.slotMinutes * 60_000;
    const start = Date.parse(result.start);
    const end = Date.parse(result.end);
    const count = Math.ceil((end - start) / slotMs);
    const need = Math.ceil(durationMinutes / result.slotMinutes);
    // A slot is free only when every asked mailbox is free: one busy person blocks it, and an
    // incomplete answer from any person makes the whole window unsafe.
    const busy = new Uint8Array(count);
    for (const person of [result.self, ...result.people]) {
        if (!person) continue;
        if (person.digits.length < count) {
            busy.fill(1);
            break;
        }
        for (let i = 0; i < count; i++) {
            if (slotBusy(person.digits[i])) busy[i] = 1;
        }
    }
    const slots: SlotResult[] = [];
    for (let i = 0; i + need <= count && slots.length < limit; i++) {
        const s = start + i * slotMs;
        const e = s + durationMinutes * 60_000;
        if (s < windowStart || e > windowEnd) continue;
        if (!coversBusinessHours(start + i * slotMs, durationMinutes)) continue;
        let ok = true;
        for (let k = 0; k < need; k++) if (busy[i + k]) ok = false;
        if (!ok) continue;
        slots.push({ start: new Date(s).toISOString(), end: new Date(e).toISOString() });
    }
    return slots;
}

/** Every minute of the slot must fall on a weekday between 09:00 and 18:00 local time. */
function coversBusinessHours(startMs: number, minutes: number): boolean {
    const endMs = startMs + minutes * 60_000;
    for (let at = startMs; at < endMs; at += 60_000) {
        const date = new Date(at);
        const weekday = date.getDay();
        if (weekday === 0 || weekday === 6) return false;
        const time = date.getHours() * 60 + date.getMinutes();
        if (time < 9 * 60 || time >= 18 * 60) return false;
    }
    return true;
}
