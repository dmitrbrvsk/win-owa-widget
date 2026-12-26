import { expect, it, vi } from 'vitest';

import { NotSent } from '../src/main/not-sent';
import { type Entry, Outbox, parseEntries } from '../src/main/outbox';
import { type Delivery, parseLetter } from '../src/shared/outbox';

const letter: Delivery = {
    to: ['a@example.com'],
    cc: [],
    subject: 'Draft',
    body: 'Hello',
    undo: 20,
};

it.each([10, 20, 30] as const)(
    'supports %i seconds to undo and gives the letter back',
    async (undo) => {
        const box = new Outbox([], vi.fn());
        const item = box.enqueue({ ...letter, undo }, 0);
        const send = vi.fn();
        expect(item.due).toBe(undo * 1000);
        await box.dispatch(send, item.due - 1);
        expect(box.cancel(item.id)).toEqual(parseLetter(letter));
        await box.dispatch(send, item.due + 1);
        expect(send).not.toHaveBeenCalled();
    },
);

it('sends a scheduled message after restart once and persists the claim before submission', async () => {
    let saved: Entry[] = [];
    const save = (entries: Entry[]) => {
        saved = entries;
    };
    const item = new Outbox([], save).enqueue({ ...letter, at: 80_000 }, 0);
    const box = new Outbox(parseEntries(saved), save);
    const send = vi.fn(async () => {
        expect(saved[0].status).toBe('sending');
        expect(() => box.cancel(item.id)).toThrow();
        const restarted = new Outbox(parseEntries(saved), save);
        expect(restarted.list()[0].status).toBe('unknown');
        await restarted.dispatch(send, 90_000);
        await box.dispatch(send, 90_000);
    });
    await box.dispatch(send, 79_999);
    expect(send).not.toHaveBeenCalled();
    await box.dispatch(send, 80_000);
    await box.dispatch(send, 81_000);
    expect(send).toHaveBeenCalledExactlyOnceWith(parseLetter(letter));
    expect(saved).toEqual([]);
});

it.each([
    [new Error('lost receipt'), 'unknown'],
    [new NotSent(), 'failed'],
] as const)('does not resend after %s', async (error, status) => {
    const send = vi.fn().mockRejectedValue(error);
    const box = new Outbox([], vi.fn());
    box.enqueue(letter, 0);
    await box.dispatch(send, 30_000);
    await box.dispatch(send, 60_000);
    expect(box.list()[0].status).toBe(status);
    expect(send).toHaveBeenCalledOnce();
});

it('fails closed on a disk error and keeps later entries during an in-flight send', async () => {
    const box = new Outbox(
        [],
        vi
            .fn()
            .mockImplementationOnce(() => {})
            .mockImplementationOnce(() => {
                throw new Error('disk');
            }),
    );
    box.enqueue(letter, 0);
    const send = vi.fn();
    await expect(box.dispatch(send, 30_000)).rejects.toThrow('disk');
    expect(send).not.toHaveBeenCalled();
    await box.dispatch(async () => {
        box.enqueue({ ...letter, subject: 'Next' }, 30_000);
    }, 30_000);
    expect(box.list().map((e) => e.subject)).toEqual(['Next']);
});

it('rejects invalid addresses, altered timings and hidden characters and deduplicates CC', () => {
    const box = new Outbox([], vi.fn());
    expect(parseLetter({ ...letter, cc: ['A@example.com'] })).toEqual(parseLetter(letter));
    for (const invalid of [
        { to: ['bad'] },
        { cc: [42] },
        { subject: 'line\nbreak' },
        { body: '\u202Eblocked' },
        { at: 1 },
        { at: NaN },
        { undo: 0 },
    ])
        expect(() => box.enqueue({ ...letter, ...invalid } as Delivery, 0)).toThrow();
    expect(() => parseEntries([{ letter, id: '1', due: 12_000, status: 'bad' }])).toThrow();
});

it('allows a user to resolve a claimed letter after the disk fails at delivery time', async () => {
    let writable = true;
    const box = new Outbox([], () => {
        if (!writable) throw new Error('disk full');
    });
    const item = box.enqueue(letter, 0);
    const send = vi.fn(async () => {
        writable = false;
    });
    expect(await box.dispatch(send, 20_000)).toBe('unknown');
    expect(box.list()[0].status).toBe('unknown');
    writable = true;
    await box.dispatch(send, 60_000);
    expect(send).toHaveBeenCalledOnce();
    expect(box.cancel(item.id).body).toBe('Hello');
});

it('retries a certainly unsent letter with a growing pause while other letters go out', async () => {
    const box = new Outbox([], vi.fn());
    const first = box.enqueue({ ...letter, undo: 10 }, 0);
    const offline = vi.fn().mockRejectedValue(new NotSent('Offline', 'offline'));
    expect(await box.dispatch(offline, 10_000)).toBeUndefined();
    expect(box.list()).toMatchObject([{ status: 'waiting' }]);
    expect(box.hasDue(39_999)).toBe(false);
    box.enqueue({ ...letter, subject: 'Second', undo: 10 }, 10_000);
    const send = vi.fn();
    expect(await box.dispatch(send, 20_000)).toBe('sent');
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ subject: 'Second' }));
    await box.dispatch(offline, 40_000);
    expect(box.hasDue(99_999)).toBe(false);
    let now = 100_000;
    for (let i = 0; i < 6; i++) {
        expect(box.hasDue(now)).toBe(true);
        // eslint-disable-next-line no-await-in-loop -- Attempts follow one another.
        await box.dispatch(offline, now);
        now += 300_000;
    }
    expect(box.cancel(first.id)).toEqual(parseLetter(letter));
});
