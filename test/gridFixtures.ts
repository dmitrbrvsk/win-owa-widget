import {
    buildGrid,
    type GridOptions,
    type GridPersonInput,
    slotCount,
    weekWindow,
} from '../src/shared/availability';

export const WEEK = weekWindow(new Date(2026, 9, 7));
// Mon 5 - Sun 11 October 2026
export const DAY = (d: number, h = 0, m = 0) => new Date(2026, 9, d, h, m).getTime();

export const OPTS: GridOptions = { workdayStartHour: 8, workdayEndHour: 20, showWeekends: false };

/** A person whose status in each slot comes from `at(slotStartMs)`. */
export function person(
    email: string,
    at: (start: number) => string = () => '0',
    extra: Partial<GridPersonInput> = {},
): GridPersonInput {
    const w = WEEK.start.getTime();
    const n = slotCount(w, WEEK.end.getTime());
    return {
        email,
        digits: Array.from({ length: n }, (_, i) => at(w + i * 30 * 60_000)).join(''),
        ...extra,
    };
}

export const grid = (people: GridPersonInput[], opts: Partial<GridOptions> = {}) =>
    buildGrid(WEEK.start.getTime(), WEEK.end.getTime(), people, { ...OPTS, ...opts });

export const hhmm = (ms: number) =>
    `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;

export const dayOf = (ms: number) => new Date(ms).getDate();

/** Busy in [from, to) local hours of a day. */
export const busyAt =
    (day: number, from: number, to: number, digit = '2') =>
    (s: number) =>
        s >= DAY(day, from) && s < DAY(day, to) ? digit : '0';

export const combine =
    (...fs: Array<(s: number) => string>) =>
    (s: number) =>
        fs.map((f) => f(s)).reduce((a, b) => String(Math.max(Number(b), Number(a))), '0');

export const NOW = new Date(2026, 9, 5, 7, 0);
