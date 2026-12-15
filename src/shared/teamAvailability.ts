import { buildGrid, statusOfDigit } from './availability';
import { emailKey } from './email';
import { type AvailabilityResult } from './types';

export function teamStatus(
    result: AvailabilityResult,
    emails: string[],
    now: Date,
    from: number,
    until: number,
) {
    const start = Date.parse(result.start);
    const step = result.slotMinutes * 60_000;
    const index = Math.floor((now.getTime() - start) / step);
    const grid = buildGrid(
        start,
        Date.parse(result.end),
        [],
        { workdayStartHour: from, workdayEndHour: until, showWeekends: false },
        result.slotMinutes,
    );
    return emails.map((email) => {
        const row =
            result.self && emailKey(result.self.email) === emailKey(email)
                ? result.self
                : result.people.find((p) => emailKey(p.email) === emailKey(email));
        const digits = !row || row.failed ? '' : row.digits;
        const status = statusOfDigit(digits[index]);
        const free = grid.slots.find((s) => s.end > now.getTime() && digits[s.digit] === '0');
        const next = free ? Math.max(free.start, now.getTime()) : undefined;
        let end = free?.end;
        if (free)
            for (const slot of grid.slots) {
                if (slot.start === end && slot.day === free.day && digits[slot.digit] === '0')
                    end = slot.end;
            }
        return { email, status, next, end };
    });
}
