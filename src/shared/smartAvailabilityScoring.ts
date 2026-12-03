import { type GridPerson, statusOfDigit } from './availability';

const MINUTE = 60_000;

type Status = 'free' | 'tentative' | 'busy' | 'unknown';
type Prefix = { blocked: Uint16Array; tentative: Uint16Array; unknown: Uint16Array };
interface PersonIndex {
    person: GridPerson;
    optional: boolean;
    prefix: Prefix;
}

export function indexPerson(person: GridPerson, count: number, optional: boolean): PersonIndex {
    const blocked = new Uint16Array(count + 1);
    const tentative = new Uint16Array(count + 1);
    const unknown = new Uint16Array(count + 1);
    for (let i = 0; i < count; i++) {
        const status = statusOfDigit(person.fullDigits[i]);
        blocked[i + 1] = blocked[i] + (status === 'busy' || status === 'oof' ? 1 : 0);
        tentative[i + 1] = tentative[i] + (status === 'tentative' ? 1 : 0);
        unknown[i + 1] = unknown[i] + (status === 'nodata' ? 1 : 0);
    }
    return { person, optional, prefix: { blocked, tentative, unknown } };
}

/** Any intersecting merged free/busy cell has to be considered: a five-minute buffer may touch
 * a full 30-minute cell. Without exact data, don't assume only its unused minutes are free. */
function statusIn(index: PersonIndex, from: number, to: number, count: number): Status {
    const low = Math.max(0, from);
    const high = Math.min(count, to);
    const { blocked, tentative, unknown } = index.prefix;
    if (index.person.failed) return 'unknown';
    if (high > low && blocked[high] > blocked[low]) return 'busy';
    if (from < 0 || to > count || unknown[high] > unknown[low]) return 'unknown';
    if (tentative[high] > tentative[low]) return 'tentative';
    return 'free';
}

interface Conflicts {
    tentative: string[];
    unknown: string[];
    optionalBusy: string[];
    optionalTentative: string[];
    optionalUnknown: string[];
    optionalCount: number;
}

export function classify(
    indexes: PersonIndex[],
    from: number,
    to: number,
    count: number,
    strict: boolean,
): Conflicts | null {
    const out: Conflicts = {
        tentative: [],
        unknown: [],
        optionalBusy: [],
        optionalTentative: [],
        optionalUnknown: [],
        optionalCount: 0,
    };
    let confirmed = 0;
    for (const index of indexes) {
        const status = statusIn(index, from, to, count);
        const { email } = index.person;
        if (index.optional) {
            out.optionalCount += 1;
            const optionalLists = {
                busy: out.optionalBusy,
                tentative: out.optionalTentative,
                unknown: out.optionalUnknown,
            };
            if (status !== 'free') optionalLists[status].push(email);
        } else {
            if (status === 'busy' || (strict && status === 'unknown')) return null;
            if (status === 'unknown') out.unknown.push(email);
            else {
                confirmed += 1;
                if (status === 'tentative') out.tentative.push(email);
            }
        }
    }
    // An option based solely on optional people, or on no known mandatory calendar, is not reliable.
    return confirmed ? out : null;
}

export function rankScore(
    conflicts: Conflicts,
    context: {
        preferenceOverlap: number;
        length: number;
        start: number;
        now: number;
        weekend: boolean;
    },
): number {
    const { preferenceOverlap, length, start, now, weekend } = context;
    const count = Math.max(1, conflicts.optionalCount);
    const optionalPenalty =
        (25 * conflicts.optionalBusy.length +
            12 * conflicts.optionalTentative.length +
            15 * conflicts.optionalUnknown.length) /
        count;
    const preferencePenalty = 15 * (1 - preferenceOverlap / length);
    const delay = Math.min(18, Math.floor(Math.max(0, start - now) / (12 * 60 * MINUTE)));
    const onHour = new Date(start).getMinutes() === 0;
    const penalty =
        optionalPenalty + preferencePenalty + delay + (onHour ? 0 : 1) + (weekend ? 25 : 0);
    // Confidence in mandatory attendance outranks all soft preferences. The bands keep the
    // displayed scores ordered by that rule: confirmed 60–100, tentative 35–59, unknown 0–34.
    const quality = Math.max(0, 1 - penalty / 84);
    if (conflicts.unknown.length)
        return Math.max(
            0,
            Math.floor(34 * quality) -
                2 * (conflicts.unknown.length - 1) -
                conflicts.tentative.length,
        );
    if (conflicts.tentative.length)
        return Math.max(35, 35 + Math.floor(24 * quality) - 2 * (conflicts.tentative.length - 1));
    return 60 + Math.round(40 * quality);
}
