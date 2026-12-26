import { afterEach, expect, it, vi } from 'vitest';

import { confirmedSlots, parseWatch, SlotWatches } from '../src/shared/slot-watch';

const now = new Date(2026, 11, 15, 8);
const input = {
    start: new Date(2026, 11, 15).toISOString(),
    end: new Date(2026, 11, 16).toISOString(),
    emails: ['a@test.ru'],
    minutes: 30,
    from: 9,
    until: 12,
    weekends: false,
    skipLunch: true,
    buffer: 0,
};
const free = { email: 'a@test.ru', digits: '0'.repeat(48) };
const result = { ...input, slotMinutes: 30, self: { ...free, email: 'me' }, people: [free] };
afterEach(() => {
    vi.useRealTimers();
});
it('requires known free intervals for every person and respects work hours', () => {
    expect(confirmedSlots(input, result, now)).toHaveLength(6);
    expect(confirmedSlots(input, { ...result, people: [] }, now)).toEqual([]);
    for (const digit of ['1', '2', '3', '4', '']) {
        expect(
            confirmedSlots(
                input,
                { ...result, people: [{ ...free, digits: digit.repeat(48) }] },
                now,
            ),
        ).toEqual([]);
    }
    expect(confirmedSlots(input, { ...result, self: free, people: [] }, now)).toHaveLength(6);
    expect(confirmedSlots(input, { ...result, self: { ...free, failed: true } }, now)).toEqual([]);
    expect(() => parseWatch({ ...input, emails: [] }, now)).toThrow();
    expect(() => parseWatch({ ...input, until: 25 }, now)).toThrow();
});
it('keeps the watch window within the availability range accepted by the main process', () => {
    const start = new Date(now);
    const end = (days: number) => new Date(start.getTime() + days * 86_400_000).toISOString();
    expect(() =>
        parseWatch({ ...input, start: start.toISOString(), end: end(14) }, now),
    ).not.toThrow();
    expect(() => parseWatch({ ...input, start: start.toISOString(), end: end(15) }, now)).toThrow(
        /14 дней/,
    );
});
it('retries, notifies once, skips an offer and rechecks before creating a draft', async () => {
    vi.useFakeTimers().setSystemTime(now);
    const store = new SlotWatches();
    const host = {
        valid: () => true,
        load: vi.fn(async () => result).mockRejectedValueOnce(new Error('offline')),
        notify: vi.fn(),
        draft: vi.fn(),
    };
    const [watch] = await store.run('a', { kind: 'start', input }, host);
    expect(watch.failed).toBe(true);
    await store.tick();
    expect(host.load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(300_000);
    await store.tick();
    await store.tick();
    expect(host.notify).toHaveBeenCalledTimes(1);
    const { id } = watch;
    expect(await store.run('b', { kind: 'list' }, host)).toEqual([]);
    await expect(store.run('b', { kind: 'stop', id }, host)).rejects.toThrow();
    const offered = new Date(2026, 11, 15, 9).getTime();
    const [second] = await store.run('a', { kind: 'skip', id, offered }, host);
    expect(second.found).toBe(new Date(2026, 11, 15, 9, 30).getTime());
    await expect(store.run('a', { kind: 'draft', id, offered }, host)).rejects.toThrow();
    expect(host.draft).not.toHaveBeenCalled();
    host.load.mockResolvedValueOnce({ ...result, people: [] });
    await expect(
        store.run('a', { kind: 'draft', id, offered: second.found }, host),
    ).rejects.toThrow();
    expect(host.draft).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300_000);
    await store.tick();
    await store.run('a', { kind: 'draft', id, offered: second.found }, host);
    expect(host.draft).toHaveBeenCalledTimes(1);
    expect(await store.run('a', { kind: 'list' }, host)).toEqual([]);
});
it('ignores a late result after privacy mode clears the session', async () => {
    vi.useFakeTimers().setSystemTime(now);
    const store = new SlotWatches();
    const host = { valid: () => true, load: async () => result, notify: vi.fn(), draft: vi.fn() };
    const task = store.run('a', { kind: 'start', input }, host);
    store.clear();
    expect(await task).toEqual([]);
    expect(host.notify).not.toHaveBeenCalled();
});
