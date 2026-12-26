import { type AvailabilityGrid } from './availability';
import { LUNCH } from './availability-slots';

// ---------- Best options ----------

export interface TimeOption {
    /** Start and end as ms since the epoch; the end is the start plus the wanted duration. */
    start: number;
    end: number;
    /** "free": nobody is busy or unsure. "tentative": nobody is busy, but somebody has it as tentative. */
    kind: 'free' | 'tentative';
    /** People (their addresses) with a tentative meeting in the way. */
    tentative: string[];
    /** People the server had no data for in this time: they do not block the option, but it is less certain. */
    unknown: string[];
    score: number;
}

const MAX_PER_DAY = 2;

/**
 * Start times at which nobody is busy or out of office for `durationMinutes`, best first.
 *
 * - Everyone free scores highest; tentative meetings of some people cost 20 points plus 5 per person.
 * - People without data do not block, but cost 10 points each (up to 30), and the option says so.
 * - Earlier is better (a point per six hours, up to 25), a start on the hour is slightly better
 *   than on the half hour, and a meeting over lunch (12:00-13:00) loses up to 10 points.
 * - Weekends (only when the grid shows them) lose 40 points.
 * - Starts in the past are never offered; a slot already begun is not offered either.
 * - The list holds distinct, non-overlapping times, at most two per day while other days have some.
 *
 * Linear in slots x people: every person's blocked/tentative/unknown slots are summed up once.
 */
export function bestOptions(
    grid: AvailabilityGrid,
    durationMinutes: number,
    now: Date,
    limit = 5,
): TimeOption[] {
    const { slots, people } = grid;
    const need = Math.max(1, Math.ceil(durationMinutes / grid.slotMinutes));
    if (limit <= 0 || !people.length || slots.length < need) return [];

    const { blocked, tentative, unknown, run } = slotCounts(grid);
    const nowMs = now.getTime();
    const candidates: TimeOption[] = [];
    const dayOf: number[] = [];
    for (let s = 0; s + need <= slots.length; s++) {
        if (run[s] < need || slots[s].start < nowMs) continue;
        let ok = true;
        const tent: string[] = [];
        const unk: string[] = [];
        for (let k = 0; k < people.length && ok; k++) {
            if (blocked[k][s + need] > blocked[k][s]) ok = false;
            else {
                if (tentative[k][s + need] > tentative[k][s]) tent.push(people[k].email);
                if (unknown[k][s + need] > unknown[k][s]) unk.push(people[k].email);
            }
        }
        // Nobody's calendar could be read: there is nothing to base a suggestion on.
        if (!ok || unk.length === people.length) continue;

        const { start } = slots[s];
        const score = slotScore(start, durationMinutes, nowMs, tent.length, unk.length);
        candidates.push({
            start,
            end: start + durationMinutes * 60_000,
            kind: tent.length ? 'tentative' : 'free',
            tentative: tent,
            unknown: unk,
            score,
        });
        dayOf.push(slots[s].day);
    }

    return selectTimeOptions(candidates, dayOf, limit);
}

/** Keep recommendations non-overlapping and spread them across days. */
export function selectTimeOptions<T extends TimeOption>(
    candidates: T[],
    days: number[],
    limit: number,
): T[] {
    const order = candidates
        .map((_, i) => i)
        .toSorted(
            (a, b) =>
                candidates[b].score - candidates[a].score ||
                candidates[a].start - candidates[b].start,
        );
    const chosen: number[] = [];
    const overlaps = (i: number) =>
        chosen.some(
            (j) =>
                candidates[i].start < candidates[j].end && candidates[j].start < candidates[i].end,
        );
    const perDay = new Map<number, number>();
    for (const cap of [MAX_PER_DAY, Infinity]) {
        for (const i of order) {
            if (chosen.length >= limit) break;
            if (chosen.includes(i) || overlaps(i) || (perDay.get(days[i]) ?? 0) >= cap) continue;
            chosen.push(i);
            perDay.set(days[i], (perDay.get(days[i]) ?? 0) + 1);
        }
    }
    return chosen.map((i) => candidates[i]);
}

function slotCounts({ people, slots }: AvailabilityGrid) {
    // prefix[k][i]: how many of the first i slots are blocking / tentative / without data for person k.
    const blocked: Int32Array[] = [];
    const tentative: Int32Array[] = [];
    const unknown: Int32Array[] = [];
    for (const p of people) {
        const b = new Int32Array(slots.length + 1);
        const t = new Int32Array(slots.length + 1);
        const u = new Int32Array(slots.length + 1);
        for (let i = 0; i < slots.length; i++) {
            const c = p.cells[i];
            b[i + 1] = b[i] + (c === 'busy' || c === 'oof' ? 1 : 0);
            t[i + 1] = t[i] + (c === 'tentative' ? 1 : 0);
            u[i + 1] = u[i] + (c === 'nodata' ? 1 : 0);
        }
        blocked.push(b);
        tentative.push(t);
        unknown.push(u);
    }

    // run[i]: how many slots in a row, without a gap, begin at slot i (a meeting cannot jump over the night).
    const run = new Int32Array(slots.length + 1);
    for (let i = slots.length - 1; i >= 0; i--) {
        run[i] =
            i + 1 < slots.length &&
            slots[i + 1].start === slots[i].end &&
            slots[i + 1].day === slots[i].day
                ? run[i + 1] + 1
                : 1;
    }

    return { blocked, tentative, unknown, run };
}
function slotScore(
    start: number,
    durationMinutes: number,
    nowMs: number,
    tentative: number,
    unknown: number,
) {
    const d = new Date(start);
    const startMin = d.getHours() * 60 + d.getMinutes();
    const lunch = Math.max(
        0,
        Math.min(startMin + durationMinutes, LUNCH.endMin) - Math.max(startMin, LUNCH.startMin),
    );
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    let score = 100;
    if (tentative) score -= 20 + 5 * tentative;
    score -= Math.min(30, 10 * unknown);
    score -= Math.round((10 * lunch) / 60);
    if (startMin % 60 !== 0) score -= 2;
    score -= Math.min(25, Math.floor(Math.max(0, start - nowMs) / (6 * 3_600_000)));
    if (weekend) score -= 40;
    return score;
}
