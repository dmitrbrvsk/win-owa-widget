import { expect, it } from 'vitest';

import { MAIL_BODY_LIMIT } from '../src/shared/mail-fields';
import { freeTimeDays, insertOwnLines } from '../src/shared/mail-free-time';

it.each([
    ['2026-12-28T10:00', 5], // Monday
    ['2027-01-01T10:00', 7], // Friday morning
    ['2027-01-01T19:00', 8], // Friday evening
    ['2027-01-02T12:00', 7], // Saturday
])('covers five working days from %s', (now, days) =>
    expect(freeTimeDays(new Date(now), 18)).toBe(days),
);

it.each([
    ['ab', 1, 'a\nX\nb', 4],
    ['a\nb', 2, 'a\nX\nb', 4],
    ['', 0, 'X\n', 2],
    ['Hi', 2, 'Hi\nX\n', 5],
])('puts the text on its own lines of %j at %i', (body, at, result, caret) =>
    expect(insertOwnLines(body, 'X', at)).toEqual({ body: result, caret }),
);

it('refuses text that no longer fits the letter', () =>
    expect(insertOwnLines('a'.repeat(MAIL_BODY_LIMIT), 'X', 0)).toBeUndefined());
