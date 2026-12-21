import { describe, expect, it } from 'vitest';

import { MeetingGate, type Operation } from '../src/main/meetingGate';
import { meetingCancelText, meetingChangeText, recurrenceText } from '../src/shared/meetingConfirm';

import { after, before } from './editMeetingFixtures';

describe('the dialogs a person answers', () => {
    it('shows the old and the new time when the meeting moves', () => {
        const t = meetingChangeText(
            before(),
            after({ start: '2026-10-09T07:00:00.000Z', end: '2026-10-09T07:30:00.000Z' }),
            ['start', 'end'],
            'ru',
            'UTC',
        );
        expect(t.detail).toMatch(/Было: .*8 октября.*07:00–07:30/);
        expect(t.detail).toMatch(/Станет: .*9 октября.*07:00–07:30/);
        expect(t.buttons).toEqual(['Отмена', 'Сохранить']);
    });

    it('names who was added and who is no longer invited', () => {
        const t = meetingChangeText(
            before(),
            after({ requiredAttendees: ['b@example.com'] }),
            ['requiredAttendees'],
            'ru',
        );
        expect(t.detail).toContain('Добавлены: b@example.com');
        expect(t.detail).toContain('Больше не приглашены: a@example.com');
    });

    it('says plainly that a cancellation reaches everybody and cannot be undone', () => {
        const t = meetingCancelText(before(), 3, 'ru', 'UTC');
        expect(t.message).toBe('Отменить встречу?');
        expect(t.detail).toContain('Встреча: Синк');
        expect(t.detail).toMatch(/3 участникам придёт уведомление/);
        expect(t.detail).toContain('Вернуть её будет нельзя');
        // The safe answer is first and is what Esc chooses.
        expect(t.buttons).toEqual(['Не отменять', 'Отменить встречу']);
    });

    it('spells a series out, so nobody sends fifty invitations without seeing it', () => {
        const m = after({ recurrence: { kind: 'weekly', end: { kind: 'count', count: 10 } } });
        expect(recurrenceText(m, 'ru')).toMatch(/Каждую неделю по \S+, 10 повторений/);
        expect(
            recurrenceText(
                after({
                    recurrence: { kind: 'weekdays', end: { kind: 'until', date: '2026-12-01' } },
                }),
                'ru',
                'UTC',
            ),
        ).toBe('Каждый будний день, до 1 декабря 2026 г.');
        expect(
            recurrenceText(
                after({ recurrence: { kind: 'daily', end: { kind: 'count', count: 1 } } }),
                'ru',
            ),
        ).toBe('Каждый день, 1 повторение');
        expect(
            recurrenceText(
                after({ recurrence: { kind: 'daily', end: { kind: 'count', count: 3 } } }),
                'ru',
            ),
        ).toBe('Каждый день, 3 повторения');
        expect(recurrenceText(after(), 'ru')).toBe('');
    });

    it('keeps a hostile subject out of the dialog it would imitate', () => {
        const t = meetingCancelText(
            before({ title: 'A\n\nОтменить встречу?‮\u200B'.repeat(5) }),
            1,
            'ru',
            'UTC',
        );
        expect(t.detail.split('\n', 1)[0]).toMatch(/^Встреча: /);
        expect(t.detail).not.toMatch(/[‮\u200B]/);
    });
});

describe('the gate holds for changes and cancellations too', () => {
    function setup(answer: boolean | 'pending' = true) {
        const calls = { confirm: 0, deliver: 0 };
        let release: (v: boolean) => void = () => {};
        let clock = Date.parse('2026-10-07T08:00:00Z');
        const gate = new MeetingGate({
            now: () => clock,
            confirm: () => Promise.resolve(true),
            deliver: async () => {},
        });
        const op = (recipients: number): Operation => ({
            recipients,
            confirm: () => {
                calls.confirm += 1;
                if (answer === 'pending') {
                    const pending = Promise.withResolvers<boolean>();
                    release = pending.resolve;
                    return pending.promise;
                }
                return Promise.resolve(answer);
            },
            deliver: async () => {
                calls.deliver += 1;
                return { status: 'updated', invited: recipients };
            },
        });
        return {
            gate,
            calls,
            op,
            release: (v: boolean) => release(v),
            advance: (ms: number) => {
                clock += ms;
            },
        };
    }

    it('asks before it sends, and sends nothing when the answer is no', async () => {
        const { gate, calls, op } = setup(false);
        expect(await gate.run(async () => op(3))).toEqual({ status: 'cancelled' });
        expect(calls).toEqual({ confirm: 1, deliver: 0 });
    });

    it('confirms changes even when nobody would be told', async () => {
        const { gate, calls, op } = setup();
        expect(await gate.run(async () => op(0))).toEqual({ status: 'updated', invited: 0 });
        expect(calls).toEqual({ confirm: 1, deliver: 1 });
    });

    it('runs one at a time, whatever the operation is', async () => {
        const { gate, calls, op, release } = setup('pending');
        const first = gate.run(async () => op(2));
        // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
        for (let i = 0; i < 50 && !calls.confirm; i++) await Promise.resolve();
        await expect(gate.run(async () => op(2))).rejects.toThrow(/ещё выполняется/);
        expect(calls.deliver).toBe(0);
        release(true);
        expect(await first).toEqual({ status: 'updated', invited: 2 });
    });

    it('counts changes against the same hourly limits as new meetings', async () => {
        const { gate, op } = setup();
        // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
        for (let i = 0; i < 10; i++) await gate.run(async () => op(1));
        await expect(gate.run(async () => op(1))).rejects.toThrow(/Слишком много встреч/);
    });

    it('spends no quota when the data turns out to be bad', async () => {
        const { gate, calls, op } = setup();
        await expect(
            gate.run(async () => {
                throw new Error('Во встрече ничего не изменилось');
            }),
        ).rejects.toThrow(/ничего не изменилось/);
        expect(calls.confirm).toBe(0);
        // and the gate is free again
        expect(await gate.run(async () => op(1))).toEqual({ status: 'updated', invited: 1 });
    });

    it('checks the limits again after the dialog, because it was open for a while', async () => {
        const { gate, op, release, advance } = setup('pending');
        const running = gate.run(async () => op(250));
        // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
        for (let i = 0; i < 50; i++) await Promise.resolve();
        advance(1000);
        release(true);
        await expect(running).resolves.toEqual({ status: 'updated', invited: 250 });
        // 250 of the 300 recipients an hour are spent: another 100 do not fit
        await expect(gate.run(async () => op(100))).rejects.toThrow(/Слишком много приглашений/);
    });
});

describe('a change is never repeated by itself', () => {
    it('calls the server once: the guarantee is that there is no second request to find', async () => {
        const source = await import('node:fs').then((fs) =>
            fs.readFileSync('src/main/owa/client.ts', 'utf8'),
        );
        const update = source.slice(
            source.indexOf('async updateMeeting('),
            source.indexOf('async cancelMeeting('),
        );
        const cancel = source.slice(
            source.indexOf('async cancelMeeting('),
            source.indexOf('async resolveNames('),
        );
        // createMeeting has exactly one repeat, and only for a meeting that mails nobody (see ews.test.ts).
        expect(update.match(/this\.ews\(/g)).toHaveLength(1);
        expect(cancel.match(/this\.ews\(/g)).toHaveLength(1);
    });
});
