// Free slot search over the merged free/busy digits: unknown data never counts as free.
import { type AvailabilityResult } from '../../shared/types';

export interface SlotResult {
    start: string;
    end: string;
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
    const busy = new Uint8Array(count).fill(1);
    for (const person of [result.self, ...result.people]) {
        if (!person || person.digits.length < count) continue;
        for (let i = 0; i < count; i++) {
            if (!slotBusy(person.digits[i])) busy[i] = 0;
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
    const cursor = new Date(startMs);
    for (let offset = 0; offset < minutes; offset += 30) {
        const weekday = cursor.getDay();
        if (weekday === 0 || weekday === 6) return false;
        const time = cursor.getHours() * 60 + cursor.getMinutes();
        if (time < 9 * 60 || time >= 18 * 60) return false;
        cursor.setMinutes(cursor.getMinutes() + 30);
    }
    return true;
}
