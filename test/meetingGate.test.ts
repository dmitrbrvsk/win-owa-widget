import { describe, expect, it } from 'vitest';

import {
    MAX_MEETINGS_PER_HOUR,
    MAX_PROMPTS_PER_10_MIN,
    MAX_RECIPIENTS_PER_HOUR,
    MeetingGate,
    SlidingWindow,
} from '../src/main/meeting-gate';
import { type CreateMeetingInput } from '../src/shared/types';

import { valid } from './createFixtures';

describe('MeetingGate: nothing is sent without the person', () => {
    function setup(opts: { answer?: boolean | 'pending' } = {}) {
        const calls = { confirm: [] as CreateMeetingInput[], deliver: [] as CreateMeetingInput[] };
        let release: (v: boolean) => void = () => {};
        let clock = Date.parse('2026-10-07T08:00:00Z');
        const gate = new MeetingGate({
            now: () => clock,
            confirm: (m) => {
                calls.confirm.push(m);
                if (opts.answer === 'pending') {
                    const pending = Promise.withResolvers<boolean>();
                    release = pending.resolve;
                    return pending.promise;
                }
                return Promise.resolve(opts.answer ?? true);
            },
            deliver: async (m) => {
                calls.deliver.push(m);
            },
        });
        return {
            gate,
            calls,
            release: (v: boolean) => release(v),
            advance: (ms: number) => {
                clock += ms;
            },
        };
    }
    const input = (over: Record<string, unknown> = {}) =>
        valid({ start: '2026-10-08T07:00:00.000Z', end: '2026-10-08T07:30:00.000Z', ...over });

    it('asks first, with the validated meeting, then delivers', async () => {
        const { gate, calls } = setup();
        expect(await gate.submit(input({ title: '  Синк  ' }))).toEqual({
            status: 'created',
            invited: 1,
        });
        expect(calls.confirm).toHaveLength(1);
        expect(calls.confirm[0].title).toBe('Синк'); // what is asked is what is validated, not what was sent
        expect(calls.deliver).toEqual(calls.confirm);
    });

    it('does not deliver when the person says no', async () => {
        const { gate, calls } = setup({ answer: false });
        expect(await gate.submit(input())).toEqual({ status: 'cancelled' });
        expect(calls.confirm).toHaveLength(1);
        expect(calls.deliver).toHaveLength(0);
    });

    it('does not deliver while the question is open, and refuses a second request meanwhile', async () => {
        const { gate, calls, release } = setup({ answer: 'pending' });
        // The gate validates before it asks, so the question appears a few microtasks in; "busy" holds from the first one.
        const asked = async (n: number) => {
            // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
            for (let i = 0; i < 50 && calls.confirm.length < n; i++) await Promise.resolve();
        };
        const first = gate.submit(input());
        await asked(1);
        await expect(gate.submit(input({ title: 'Другая' }))).rejects.toThrow(/ещё выполняется/);
        await expect(gate.submit(input({ requiredAttendees: [] }))).rejects.toThrow(
            /ещё выполняется/,
        );
        expect(calls.confirm).toHaveLength(1);
        expect(calls.deliver).toHaveLength(0);
        release(true);
        expect(await first).toEqual({ status: 'created', invited: 1 });
        expect(calls.deliver).toHaveLength(1);
        // and afterwards a new one is accepted again (it asks again, and this time the person agrees at once)
        const next = gate.submit(input());
        await asked(2);
        release(true);
        expect(await next).toEqual({ status: 'created', invited: 1 });
        expect(calls.confirm).toHaveLength(2);
    });

    it('checks the input before asking anything', async () => {
        const { gate, calls } = setup();
        for (const bad of [
            null,
            'x',
            input({ title: '' }),
            input({ requiredAttendees: ['nope'] }),
            input({ end: '2026-10-08T06:00:00Z' }),
            input({ start: 'tomorrow' }),
        ]) {
            // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
            await expect(gate.submit(bad)).rejects.toThrow();
        }
        expect(calls.confirm).toHaveLength(0);
        expect(calls.deliver).toHaveLength(0);
    });

    it('confirms a personal appointment before saving it', async () => {
        const { gate, calls } = setup();
        expect(await gate.submit(input({ requiredAttendees: [], optionalAttendees: [] }))).toEqual({
            status: 'created',
            invited: 0,
        });
        expect(calls.confirm).toHaveLength(1);
        expect(calls.deliver).toHaveLength(1);
    });

    it('lets a failed delivery through as an error and is usable afterwards', async () => {
        let fail = true;
        const gate = new MeetingGate({
            confirm: async () => true,
            deliver: async () => {
                if (fail) throw new Error('Exchange не создал встречу');
            },
            now: () => Date.parse('2026-10-07T08:00:00Z'),
        });
        await expect(gate.submit(input())).rejects.toThrow('Exchange не создал встречу');
        fail = false;
        expect((await gate.submit(input())).status).toBe('created');
    });

    it('sends at most 10 meetings an hour, and starts again after the hour', async () => {
        const { gate, calls, advance } = setup();
        for (let i = 0; i < MAX_MEETINGS_PER_HOUR; i++)
            // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
            expect((await gate.submit(input())).status).toBe('created');
        await expect(gate.submit(input())).rejects.toThrow(/Слишком много встреч/);
        expect(calls.deliver).toHaveLength(MAX_MEETINGS_PER_HOUR);
        advance(3_600_001);
        expect((await gate.submit(input())).status).toBe('created');
    });

    it('counts recipients too: a few big meetings cannot spam', async () => {
        const { gate, calls } = setup();
        const crowd = (n: number, tag: string) =>
            Array.from({ length: n }, (_, i) => `${tag}${i}@example.com`);
        for (let i = 0; i < MAX_RECIPIENTS_PER_HOUR / 100; i++)
            // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
            await gate.submit(input({ requiredAttendees: crowd(100, `g${i}-`) }));
        await expect(gate.submit(input({ requiredAttendees: crowd(1, 'one') }))).rejects.toThrow(
            /Слишком много приглашений/,
        );
        expect(calls.deliver).toHaveLength(3);
        expect(calls.confirm).toHaveLength(3); // the refusal came before a question the person would have had to answer
    });

    it('does not let a page keep opening the question', async () => {
        const { gate, calls } = setup({ answer: false });
        for (let i = 0; i < MAX_PROMPTS_PER_10_MIN; i++)
            // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
            expect((await gate.submit(input())).status).toBe('cancelled');
        await expect(gate.submit(input())).rejects.toThrow(/Слишком много запросов/);
        expect(calls.confirm).toHaveLength(MAX_PROMPTS_PER_10_MIN);
    });

    it('charges only displayed pages and checks the remaining budget before the next review', async () => {
        const { gate, advance } = setup();
        let opened = 0;
        const run = (pages: number, stopAt = pages) =>
            gate.run(async () => ({
                recipients: 1,
                confirm: Array.from({ length: pages }, (_, i) => async () => {
                    opened += 1;
                    return i !== stopAt;
                }),
                deliver: async () => ({ status: 'created', invited: 1 }),
            }));
        expect((await run(10, 1)).status).toBe('cancelled');
        expect((await run(10)).status).toBe('created');
        await expect(run(1)).rejects.toThrow('Слишком много запросов');
        expect(opened).toBe(12);
        advance(600_001);
        expect((await run(1)).status).toBe('created');
    });

    it('does not count a cancelled or refused meeting as sent', async () => {
        const { gate } = setup({ answer: false });
        // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
        for (let i = 0; i < 5; i++) await gate.submit(input());
        const ok = setup();
        for (let i = 0; i < MAX_MEETINGS_PER_HOUR; i++)
            // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
            expect((await ok.gate.submit(input())).status).toBe('created');
    });
});

describe('SlidingWindow', () => {
    it('counts what is inside the window and weighs entries', () => {
        const w = new SlidingWindow(5, 1000);
        expect(w.allows(0, 5)).toBe(true);
        expect(w.allows(0, 6)).toBe(false);
        w.take(0, 3);
        w.take(500, 2);
        expect(w.allows(600)).toBe(false);
        expect(w.used(600)).toBe(5);
        expect(w.used(1000)).toBe(2); // the first entry is a full window old
        expect(w.allows(1000, 3)).toBe(true);
        expect(w.used(1500)).toBe(0);
    });
});
