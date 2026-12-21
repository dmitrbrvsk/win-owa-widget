import { digitOfStatus, SLOT_MINUTES, slotCount } from '../shared/availability';
import {
    type AvailabilityEvent,
    type AvailabilityRequest,
    type AvailabilityResult,
    type AvailabilityStatus,
    type PersonAvailability,
} from '../shared/types';

// ---------- Free time search ----------

const SUBJECTS = [
    'Планерка',
    'Ревью дизайна',
    'Созвон с заказчиком',
    'Синк по релизу',
    'Собеседование',
    'Обучение',
    'Демо',
    'Бюджет',
    'Ретроспектива',
    'Разбор инцидента',
];

/** FNV-1a: a small stable hash, so the same address always gets the same fictional calendar. */
export function fnv(text: string): number {
    let h = 0x81_1c_9d_c5;
    for (let i = 0; i < text.length; i++) {
        // eslint-disable-next-line no-bitwise, unicorn/prefer-code-point -- FNV-1a hashes UTF-16 code units; changing to code points would change deterministic demo calendars.
        h ^= text.charCodeAt(i);
        // eslint-disable-next-line no-bitwise -- Extract unsigned 32-bit FNV hash bits to preserve the deterministic demo dataset.
        h = Math.imul(h, 0x01_00_01_93) >>> 0;
    }
    return h;
}

/** Addresses that start with "noaccess" or "nodata" play a mailbox the server has no free/busy for. */
const hasNoData = (email: string) => /^(noaccess|nodata)/.test(email);

function demoPerson(email: string, windowStart: number, windowEnd: number): PersonAvailability {
    const slots = slotCount(windowStart, windowEnd);
    const slotMs = SLOT_MINUTES * 60_000;
    if (hasNoData(email))
        return { email, digits: '4'.repeat(slots), failed: true, error: 'ErrorNoFreeBusyAccess' };
    const digits = Array.from({ length: slots }, () => '0');
    const events: AvailabilityEvent[] = [];
    // About half of the people let the viewer see subjects, the others only free/busy.
    const withSubjects = fnv(email) % 2 === 0;
    const place = (from: number, to: number, status: AvailabilityStatus, subject: string) => {
        const a = Math.max(0, Math.floor((from - windowStart) / slotMs));
        const b = Math.min(slots, Math.ceil((to - windowStart) / slotMs));
        for (let i = a; i < b; i++)
            if (digitOfStatus(status) > digits[i]) digits[i] = digitOfStatus(status);
        events.push({
            start: new Date(from).toISOString(),
            end: new Date(to).toISOString(),
            status,
            subject: withSubjects ? subject : undefined,
        });
    };
    const first = new Date(windowStart);
    for (
        let day = new Date(first.getFullYear(), first.getMonth(), first.getDate());
        day.getTime() < windowEnd;
        day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)
    ) {
        const weekday = day.getDay();
        if (weekday === 0 || weekday === 6) continue;
        const key = `${email}|${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
        if (
            weekday === 3 &&
            fnv(`${email}|oof|${day.getMonth()}-${Math.floor(day.getDate() / 7)}`) % 7 === 0
        ) {
            place(
                new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0).getTime(),
                new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime(),
                'oof',
                'Отпуск',
            );
            continue;
        }
        const blocks = 2 + (fnv(key) % 3);
        for (let j = 0; j < blocks; j++) {
            const h = fnv(`${key}|${j}`);
            const minute = 8 * 60 + (h % 20) * 30; // 08:00 … 17:30
            // eslint-disable-next-line no-bitwise -- Extract unsigned 32-bit FNV hash bits to preserve the deterministic demo dataset.
            const length = 30 * (1 + ((h >>> 8) % 4)); // 30 … 120 minutes
            const from = new Date(
                day.getFullYear(),
                day.getMonth(),
                day.getDate(),
                0,
                minute,
            ).getTime();
            place(
                from,
                from + length * 60_000,
                h % 5 === 0 ? 'tentative' : 'busy',
                // eslint-disable-next-line no-bitwise -- Extract unsigned 32-bit FNV hash bits to preserve the deterministic demo dataset.
                SUBJECTS[(h >>> 12) % SUBJECTS.length],
            );
        }
    }
    return { email, digits: digits.join(''), events };
}

/** Fictional free/busy for the demo mode and the browser mock: deterministic, no server. "Me" is left to the calendar. */
export function demoAvailability(req: AvailabilityRequest): AvailabilityResult {
    const start = Date.parse(req.start);
    const end = Date.parse(req.end);
    // The demo has a "signed-in user" too, so the grid shows the own row the way a real server's answer does.
    return {
        start: req.start,
        end: req.end,
        slotMinutes: SLOT_MINUTES,
        self: demoPerson('demo.me@example.com', start, end),
        people: req.emails.map((e) => demoPerson(e, start, end)),
    };
}
