import { expect, it } from 'vitest';

import { formFromPrefill } from '../src/renderer/create-form-state';
import { hasSchedule, parseMeetingText, savedGuests } from '../src/shared/meeting-text';
import { parseCreatePrefill } from '../src/shared/validate';

const now = new Date(2027, 0, 11, 9, 0);
const parse = (s: string) => parseMeetingText(s, now, true);
it('extracts local date, title, names and duration', () => {
    expect(
        parse('Завтра в 15:00 встреча с Ивановым и Петровым на 45 минут обсудить релиз'),
    ).toMatchObject({
        title: 'обсудить релиз',
        names: ['Ивановым', 'Петровым'],
        start: new Date(2027, 0, 12, 15),
        duration: 45,
    });
    expect(parse('забронируй мне час завтра утром')).toMatchObject({
        title: 'Focus Time',
        early: true,
        duration: 60,
        day: new Date(2027, 0, 12),
    });
    expect(parse('найди 30 минут с моей командой в пятницу')).toMatchObject({
        names: ['моей командой'],
        day: new Date(2027, 0, 15),
    });
    expect(parse('встреча с Александром через 20 минут')).toMatchObject({
        names: ['Александром'],
        start: new Date(2027, 0, 11, 9, 20),
        duration: 30,
    });
    expect(parse('Review with Jo, Kim tomorrow at 15:10 for 2 hours')).toMatchObject({
        title: 'Review',
        names: ['Jo', 'Kim'],
        duration: 120,
    });
    expect(parse('послезавтра в 9:05')).toMatchObject({ start: new Date(2027, 0, 13, 9, 5) });
    expect(parse('обед каждый будний день в 13:00')).toMatchObject({
        weekdays: true,
        duration: 60,
        title: 'обед',
    });
    expect(
        parseMeetingText('every weekday at 08:00', new Date(2027, 0, 15, 12), false)?.start,
    ).toEqual(new Date(2027, 0, 18, 8));
    expect(formFromPrefill(parseCreatePrefill({ repeat: 'weekdays' })).repeat).toBe('weekdays');
    expect(parseCreatePrefill({ repeat: 'daily' })).not.toHaveProperty('repeat');
});
it('does not replace command search and matches only a unique team', () => {
    expect(hasSchedule('open settings')).toBe(false);
    expect(hasSchedule('in 25 min')).toBe(true);
    expect(parse('meeting')).toBeUndefined();
    expect(parse('x'.repeat(510))).toBeUndefined();
    const team = { name: 'Моя команда', id: 'team', emails: ['a@example.org'] };
    expect(savedGuests('моей командой', [team])).toEqual(team.emails);
    expect(savedGuests('Alex', [team])).toBeUndefined();
    expect(() => savedGuests('my team', [])).toThrow();
    expect(() => savedGuests('my team', [team, team])).toThrow();
});
it.each([
    'в 05:00',
    'tomorrow at 0 AM',
    'tomorrow at 13:15PM',
    'tomorrow at 13:15 PM.',
    'tomorrow at 0:30 a.m.',
    'tomorrow at 3:00 PM, at 4:00 PM.',
    'завтра в 30:61',
    'tomorrow in 10 minutes',
    'в 10:00 в 12:00',
    'завтра на 300 минут',
    'через 0 минут',
    'сегодня с а',
    'сегодня и завтра',
])('rejects invalid or ambiguous text %s', (s) => {
    expect(() => parse(s)).toThrow();
});

it.each([
    ['3:00 PM', 15, 0],
    ['3:00 PM.', 15, 0],
    ['12:00 AM.', 0, 0],
    ['12:00 p.m.', 12, 0],
    ['3:15p.m.!', 15, 15],
    ['9AM?', 9, 0],
    ['3 p. m.', 15, 0],
    ['12 am', 0, 0],
    ['12:05pm', 12, 5],
    ['1:15AM', 1, 15],
    ['3pm', 15, 0],
    ['23:59', 23, 59],
] as const)('parses %s as local time and removes it from the title', (clock, hour, minute) => {
    expect(parseMeetingText(`Review tomorrow at ${clock}`, now, false)).toMatchObject({
        title: 'Review',
        start: new Date(2027, 0, 12, hour, minute),
    });
});

it('keeps punctuation in the subject and guest address when parsing a clock suffix', () => {
    expect(hasSchedule('3pm.')).toBe(true);
    expect(
        parseMeetingText(
            'Review v2.1 with jo.smith@example.org tomorrow at 3:00 p.m., for 45 minutes',
            now,
            false,
        ),
    ).toMatchObject({
        title: 'Review v2.1',
        names: ['jo.smith@example.org'],
        start: new Date(2027, 0, 12, 15),
        duration: 45,
    });
});

it('consumes punctuation only on complete schedule tokens', () => {
    expect(hasSchedule('Завтра!')).toBe(true);
    expect(hasSchedule('tomorrow.example.org')).toBe(false);
    expect(parse('В пятницу, утром… Обзор v2.1 на час!')).toMatchObject({
        day: new Date(2027, 0, 15),
        early: true,
        title: 'Обзор v2.1',
        duration: 60,
    });
    expect(parse('Review with jo.smith@example.org in 20 minutes.')).toMatchObject({
        names: ['jo.smith@example.org'],
        start: new Date(2027, 0, 11, 9, 20),
    });
    expect(parse('Lunch every weekday, at 13:00')?.weekdays).toBe(true);
    expect(() => parse('today, tomorrow. at 15:00')).toThrow();
    expect(() => parse('завтра в 15:00 на 30 минут, на 45 минут.')).toThrow();
    expect(() => parse('tomorrow at 15:00 for 300 minutes!')).toThrow();
});
