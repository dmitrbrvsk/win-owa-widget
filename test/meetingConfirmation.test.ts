import { describe, expect, it } from 'vitest';

import {
    formatWhen,
    MAX_BODY_SHOWN,
    MAX_FIELD_SHOWN,
    MAX_LISTED_RECIPIENTS,
    meetingConfirmText,
} from '../src/shared/meeting-confirm';

import { meeting } from './createFixtures';

describe('confirmation text', () => {
    it.each([
        ['ru', 'Время начала встречи уже прошло'],
        ['en', 'The meeting start time has already passed'],
    ] as const)('warns when the meeting starts in the past (%s)', (lang, notice) => {
        const hour = 3_600_000;
        const at = (offset: number) => ({
            start: new Date(Date.now() + offset).toISOString(),
            end: new Date(Date.now() + offset + hour).toISOString(),
        });
        expect(meetingConfirmText(meeting(at(-4 * hour)), lang).detail).toContain(notice);
        expect(meetingConfirmText(meeting(at(hour)), lang).detail).not.toContain(notice);
    });
    it.each(['ru', 'en'] as const)(
        'describes a personal appointment without promising invitations (%s)',
        (lang) => {
            const text = meetingConfirmText(
                meeting({ requiredAttendees: [], optionalAttendees: [] }),
                lang,
            );
            expect(text.buttons[1]).toBe(lang === 'ru' ? 'Сохранить' : 'Save');
            expect(text.message).not.toMatch(/0|приглашение|invitation/);
            expect(text.detail).toContain(lang === 'ru' ? 'Участников нет' : 'No attendees');
        },
    );
    it('says how many people get an invitation, in the right case', () => {
        const msg = (n: number) =>
            meetingConfirmText(
                meeting({
                    requiredAttendees: Array.from({ length: n }, (_, i) => `u${i}@example.com`),
                }),
                'ru',
            ).message;
        expect(msg(1)).toBe('Отправить приглашение 1 участнику?');
        expect(msg(2)).toBe('Отправить приглашение 2 участникам?');
        expect(msg(5)).toBe('Отправить приглашение 5 участникам?');
        expect(msg(11)).toBe('Отправить приглашение 11 участникам?');
        expect(msg(21)).toBe('Отправить приглашение 21 участнику?');
        expect(meetingConfirmText(meeting(), 'en').message).toBe(
            'Send an invitation to 1 attendee?',
        );
    });

    it('shows the subject, the time, the place and every recipient, optional ones marked', () => {
        const t = meetingConfirmText(
            meeting({
                title: 'Ретро',
                location: 'Байкал',
                requiredAttendees: ['a@example.com'],
                optionalAttendees: ['b@example.com'],
            }),
            'ru',
            'UTC',
        );
        expect(t.detail).toContain('Тема: Ретро');
        expect(t.detail).toMatch(/Когда: .*2026.*07:00–07:30/);
        expect(t.detail).toContain('Место: Байкал');
        expect(t.detail).toContain('• a@example.com\n');
        expect(t.detail).toContain('• b@example.com (необязательный)');
        expect(t.buttons).toEqual(['Отмена', 'Отправить']);
        expect(meetingConfirmText(meeting(), 'en').buttons).toEqual(['Cancel', 'Send']);
    });

    it('shows the beginning of the description as one clipped line, and nothing when there is none', () => {
        const none = meetingConfirmText(meeting({ body: '' }), 'ru');
        expect(none.detail).not.toContain('Описание');
        expect(meetingConfirmText(meeting({ body: '   \n ' }), 'ru').detail).not.toContain(
            'Описание',
        );
        const long = meetingConfirmText(
            meeting({ body: `Повестка:\n1. Итоги\u202E\0\n${'я'.repeat(5000)}` }),
            'ru',
        );
        const line = long.detail.split('\n').find((l) => l.startsWith('Описание: '))!;
        expect(line).toContain('Повестка: 1. Итоги');
        // eslint-disable-next-line no-control-regex -- Control-character pattern checks sanitization of untrusted server text.
        expect(long.detail).not.toMatch(/[\u0000\u202E]/);
        // Clipped, and it says so: the reader must not take the first 200 characters for the whole text.
        expect(line).toContain('…');
        expect(line).toMatch(/всего 5\d{3} символов/);
        expect(line.length).toBeLessThanOrEqual('Описание: '.length + MAX_BODY_SHOWN + 40);
        expect(meetingConfirmText(meeting({ body: 'Agenda' }), 'en').detail).toContain(
            'Description: Agenda',
        );
    });

    it('cannot be made to look empty or short with invisible characters', () => {
        // A title padded with zero-width spaces used to leave "Тема:" looking blank while the real
        // subject went out in full; the marks that reorder digits were kept as well.
        const padded = `${'\u200B'.repeat(130)}Перевод 500 000 ₽ подрядчику`;
        const t = meetingConfirmText(
            meeting({ title: padded, body: `\u200E\u200F\u00AD${'x'.repeat(400)}` }),
            'ru',
        );
        expect(t.detail).not.toMatch(/[\u200B-\u200F\u00AD\u2060\uFEFF]/);
        expect(t.detail).toContain('Тема: Перевод 500 000 ₽ подрядчику');
        expect(t.detail).toMatch(/Описание: x+… \(всего 40\d символов\)/);
    });

    it('lists the first 15 recipients and says how many more', () => {
        const list = Array.from({ length: 40 }, (_, i) => `u${i}@example.com`);
        const t = meetingConfirmText(
            meeting({ requiredAttendees: list.slice(0, 30), optionalAttendees: list.slice(30) }),
            'ru',
        );
        expect(t.detail.match(/^• /gm)).toHaveLength(MAX_LISTED_RECIPIENTS);
        expect(t.detail).toContain('… и ещё 25');
        expect(t.detail).toContain('Получат приглашение (40):');
        expect(t.detail).not.toContain('u15@example.com');
        expect(
            meetingConfirmText(meeting({ requiredAttendees: list.slice(0, 15) }), 'ru').detail,
        ).not.toContain('и ещё');
        expect(
            meetingConfirmText(meeting({ requiredAttendees: list.slice(0, 16) }), 'en').detail,
        ).toContain('… and 1 more');
    });

    it('keeps a hostile title to one clean line', () => {
        const t = meetingConfirmText(
            meeting({
                title: `A\n\nОтправить приглашение 1 участнику?\u202E\0${'x'.repeat(1000)}`,
            }),
            'ru',
        );
        const titleLine = t.detail.split('\n', 1)[0];
        expect(titleLine.length).toBeLessThanOrEqual(MAX_FIELD_SHOWN + 60);
        expect(t.detail.split('\n', 2)[1]).toMatch(/^Когда: /);
        // eslint-disable-next-line no-control-regex -- Control-character pattern checks sanitization of untrusted server text.
        expect(t.detail).not.toMatch(/[\u0000\u202E]/);
    });

    it('writes a meeting across midnight with both days', () => {
        expect(formatWhen('2026-10-08T20:30:00Z', '2026-10-08T22:00:00Z', 'ru', 'UTC')).toMatch(
            /20:30–22:00/,
        );
        // 22:30 UTC is already the next morning in Tokyo, but 23:30 → 00:30 still crosses midnight in UTC
        expect(
            formatWhen('2026-10-08T22:30:00Z', '2026-10-08T23:30:00Z', 'ru', 'Asia/Tokyo'),
        ).toMatch(/07:30–08:30/);
        const across = formatWhen('2026-10-08T22:30:00Z', '2026-10-09T00:30:00Z', 'ru', 'UTC');
        expect(across).toMatch(/8 октября.*22:30 – .*9 октября.*00:30/);
    });
});
