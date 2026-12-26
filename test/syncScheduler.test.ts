import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { OwaError, retryAfter } from '../src/main/owa/errors';
import { SyncScheduler } from '../src/main/sync-scheduler';

const MINUTE = 60_000;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

function fixture() {
    const state = { online: true, authorized: true, interval: MINUTE };
    const errors: unknown[] = [];
    const offline = vi.fn();
    const attempt = vi.fn();
    const scheduler = new SyncScheduler({
        interval: () => state.interval,
        online: () => state.online,
        canSchedule: () => state.authorized,
        offline,
        sync: async () => {
            if (!scheduler.allowSync()) return;
            attempt();
            scheduler.complete(errors.shift());
        },
    });
    return { attempt, errors, offline, scheduler, state };
}

it('rechecks network availability and refreshes immediately when a connection returns', async () => {
    const { scheduler, state, attempt, offline } = fixture();
    scheduler.start();
    expect(attempt).toHaveBeenCalledOnce();

    state.online = false;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(offline).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(attempt).toHaveBeenCalledOnce();

    state.online = true;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(offline).toHaveBeenCalledOnce();
});

it('backs off increasingly on Exchange failures and resumes the configured interval on success', async () => {
    const { scheduler, attempt, errors, state } = fixture();
    errors.push(new OwaError('network', 'Unavailable'), new OwaError('server', 'Upstream', 502));
    scheduler.start();

    await vi.advanceTimersByTimeAsync(2 * MINUTE - 1);
    expect(attempt).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(attempt).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(attempt).toHaveBeenCalledTimes(3);
    state.interval = 3 * MINUTE;
    scheduler.intervalChanged();
    await vi.advanceTimersByTimeAsync(3 * MINUTE - 1);
    expect(attempt).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(attempt).toHaveBeenCalledTimes(4);
});

it('honors Retry-After during network recovery and suspends retries after an auth latch', async () => {
    const { scheduler, attempt, errors, state } = fixture();
    errors.push(new OwaError('server', 'Busy', 429, undefined, Date.now() + 3 * MINUTE));
    scheduler.start();
    state.online = false;
    await vi.advanceTimersByTimeAsync(15_000);
    state.online = true;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(scheduler.allowSync()).toBe(false);
    expect(attempt).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2 * MINUTE + 30_000);
    expect(attempt).toHaveBeenCalledTimes(2);

    state.authorized = false;
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(attempt).toHaveBeenCalledTimes(2);
});

it('parses Retry-After delays and HTTP dates', () => {
    const now = Date.now();
    expect(retryAfter(['120'], now)).toBe(now + 2 * MINUTE);
    expect(retryAfter(new Date(now + MINUTE).toUTCString(), now)).toBe(now + MINUTE);
    expect(retryAfter('tomorrow', now)).toBeUndefined();
    expect(retryAfter(new Date(now - MINUTE).toUTCString(), now)).toBeUndefined();
});
