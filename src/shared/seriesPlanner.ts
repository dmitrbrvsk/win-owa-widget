import { MAX_RANGE_DAYS, SLOT_MINUTES } from './availabilitySlots';
import { dateText, localDate, shiftTime, type Slot, timeText } from './meetingForm';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type PersonAvailability,
    type Recurrence,
} from './types';

export interface SeriesInput {
    startDate: string;
    preferred?: string;
    recurrence: Recurrence;
    duration: number;
    fromHour: number;
    toHour: number;
    required: string[];
    optional: string[];
}

export interface SeriesOption {
    slot: Slot;
    free: number;
    total: number;
    optionalFree: number;
    conflicts: string[];
    unknown: string[];
}

export const SERIES_SAMPLE = 12;

function weekdaysOnly(date: Date) {
    return date.getDay() !== 0 && date.getDay() !== 6;
}

function seriesDays(input: SeriesInput) {
    const { kind, end } = input.recurrence;
    const day = localDate(input.startDate, '00:00');
    if (!day || !end || kind === 'none') return [];
    const step = { weekly: 7, biweekly: 14, weekdays: 1, daily: 1 }[kind];
    const days: Date[] = [];
    const count = end.kind === 'count' ? Math.min(SERIES_SAMPLE, end.count) : SERIES_SAMPLE;
    while (days.length < count && (end.kind === 'count' || dateText(day) <= end.date)) {
        if (kind !== 'weekdays' || weekdaysOnly(day)) days.push(new Date(day));
        day.setDate(day.getDate() + step);
    }
    return days;
}

export function slotStatus(
    person: PersonAvailability | undefined,
    answer: AvailabilityResult,
    start: number,
    end: number,
) {
    const base = Date.parse(answer.start);
    const step = answer.slotMinutes * 60_000;
    if (!person || person.failed || !(step > 0) || start < base || end > Date.parse(answer.end))
        return 'unknown';
    const from = Math.floor((start - base) / step);
    const to = Math.ceil((end - base) / step);
    const digits = person.digits.slice(from, to);
    if (/[123]/.test(digits)) return 'busy';
    return digits.length === to - from && /^0+$/.test(digits) ? 'free' : 'unknown';
}

function evaluate(option: SeriesOption, day: Date, input: SeriesInput, answer: AvailabilityResult) {
    const key = dateText(day);
    const date = localDate(key, option.slot.start)!;
    const start = date.getTime();
    const end = start + input.duration * 60_000;
    const byEmail = (address: string) =>
        answer.self?.email.toLowerCase() === address.toLowerCase()
            ? answer.self
            : answer.people.find((p) => p.email.toLowerCase() === address.toLowerCase());
    const check = (p?: PersonAvailability) => slotStatus(p, answer, start, end);
    const required = new Set([
        check(answer.self),
        ...input.required.map((email) => check(byEmail(email))),
    ]);
    if (timeText(date) !== option.slot.start || timeText(new Date(end)) !== option.slot.end)
        option.unknown.push(key);
    else if (required.has('busy')) option.conflicts.push(key);
    else if (required.has('unknown')) option.unknown.push(key);
    else {
        option.free += 1;
        option.optionalFree += input.optional.filter(
            (email) => check(byEmail(email)) === 'free',
        ).length;
    }
}

function candidates(input: SeriesInput, now: number) {
    const days = seriesDays(input);
    if (!days.length || input.duration <= 0) return [];
    const weekly = ['weekly', 'biweekly'].includes(input.recurrence.kind);
    const variants: Array<{ dates: Date[]; options: SeriesOption[] }> = [];
    const until = input.recurrence.end;
    for (let offset = 0; offset < (weekly ? 7 : 1); offset++) {
        const dates = days
            .map((day) => localDate(dateText(day), '00:00', offset)!)
            .filter((date) => until?.kind !== 'until' || dateText(date) <= until.date);
        if (!dates.length || (offset && !weekdaysOnly(dates[0]))) continue;
        const options: SeriesOption[] = [];
        for (
            let min = input.fromHour * 60;
            min + input.duration <= input.toHour * 60;
            min += SLOT_MINUTES
        ) {
            const start = shiftTime('00:00', min);
            const date = dateText(dates[0]);
            if (localDate(date, start)!.getTime() <= now) continue;
            options.push({
                slot: {
                    date,
                    start,
                    end: shiftTime(start, input.duration),
                    duration: input.duration,
                },
                total: dates.length,
                free: 0,
                optionalFree: 0,
                unknown: [],
                conflicts: [],
            });
        }
        if (options.length) variants.push({ dates, options });
    }
    return variants;
}

export async function planSeries(
    input: SeriesInput,
    load: (request: AvailabilityRequest) => Promise<AvailabilityResult>,
    now = Date.now(),
) {
    const variants = candidates(input, now);
    if (!variants.length) return [];
    await checkVariants(variants, input, load);
    return rankVariants(variants, input);
}

type Variant = { dates: Date[]; options: SeriesOption[] };

/** Check the exact requested wall time, including options that have zero free dates. */
export async function checkSeries(
    input: SeriesInput,
    slot: Slot,
    load: (request: AvailabilityRequest) => Promise<AvailabilityResult>,
) {
    const dates = seriesDays(input);
    const option: SeriesOption = {
        slot,
        total: dates.length,
        free: 0,
        optionalFree: 0,
        unknown: [],
        conflicts: [],
    };
    await checkVariants([{ dates, options: [option] }], input, load);
    return option;
}

async function checkVariants(
    variants: Variant[],
    input: SeriesInput,
    load: (request: AvailabilityRequest) => Promise<AvailabilityResult>,
) {
    const emails = [...new Set([...input.required, ...input.optional])];
    const dates = variants.flatMap((v) => v.dates).toSorted((a, b) => a.getTime() - b.getTime());
    let lastEnd = 0;
    for (const date of dates) {
        if (date.getTime() < lastEnd) continue;
        // Calendar days, with room for an extra DST hour in Exchange's 14-day limit.
        const end = localDate(dateText(date), '00:00', MAX_RANGE_DAYS - 1)!;
        const stop = localDate(dateText(dates.at(-1)!), '00:00', 1)!;
        lastEnd = Math.min(end.getTime(), stop.getTime());
        // eslint-disable-next-line no-await-in-loop -- The account has a single free/busy request queue.
        const result = await load({
            emails,
            start: date.toISOString(),
            end: new Date(lastEnd).toISOString(),
        });
        for (const v of variants)
            for (const day of v.dates) {
                if (day < date || day.getTime() >= lastEnd) continue;
                for (const option of v.options) evaluate(option, day, input, result);
            }
    }
}
function rankVariants(variants: Variant[], input: SeriesInput) {
    const distance = (o: SeriesOption) =>
        input.preferred
            ? Math.abs(
                  localDate(input.startDate, o.slot.start)!.getTime() -
                      (localDate(input.startDate, input.preferred)?.getTime() ?? 0),
              )
            : 0;
    return variants
        .flatMap((v) => v.options)
        .filter((o) => o.free > 0)
        .toSorted(
            (a, b) =>
                b.free - a.free ||
                b.optionalFree - a.optionalFree ||
                a.unknown.length - b.unknown.length ||
                distance(a) - distance(b),
        )
        .slice(0, 5);
}
