// Free time typed into a letter: how far ahead to look and where the text goes.
import { MAIL_BODY_LIMIT } from './mail-fields';

const WORKING_DAYS = 5;

/**
 * Calendar days from today that hold five days from Monday to Friday; today does not count once
 * working hours are over.
 */
export function freeTimeDays(now: Date, workdayEndHour: number): number {
    let days = 0;
    for (let working = 0; working < WORKING_DAYS; days += 1) {
        const weekday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).getDay();
        const over = days === 0 && now.getHours() >= workdayEndHour;
        if (weekday !== 0 && weekday !== 6 && !over) working += 1;
    }
    return days;
}

/**
 * The letter with `text` on lines of its own at `at`, and the caret on the line after it;
 * `undefined` when the letter gets too long.
 */
export function insertOwnLines(body: string, text: string, at: number) {
    const before = body.slice(0, at);
    const after = body.slice(at);
    const head = before && !before.endsWith('\n') ? `${before}\n` : before;
    const tail = after.startsWith('\n') ? after : `\n${after}`;
    const result = `${head}${text}${tail}`;
    return result.length > MAIL_BODY_LIMIT
        ? undefined
        : { body: result, caret: head.length + text.length + 1 };
}
