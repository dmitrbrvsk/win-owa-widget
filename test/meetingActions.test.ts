import { expect, it, vi } from 'vitest';

import { OwaError } from '../src/main/owa/errors';

import { event, remote, setup } from './calendarFixture';

it('applies a series reply only to active occurrences with the same stable identity', async () => {
    const first = {
        ...event,
        isRecurring: true,
        seriesId: 'alpha',
        isOrganizer: false,
        responseType: 'notResponded' as const,
    };
    const { service } = setup(first);
    remote.fetchCalendarView.mockResolvedValueOnce([
        first,
        { ...first, id: 'next' },
        { ...first, id: 'other', seriesId: 'beta' },
        { ...first, id: 'cancelled', isCancelled: true },
    ]);
    await service.syncNow();
    await service.respond(first.id, 'accept', undefined, { series: true, notify: false });
    expect(service.events.map((e) => e.responseType)).toEqual([
        'accepted',
        'accepted',
        'notResponded',
        'notResponded',
    ]);
});

it('keeps stale and failed cancellations and stops a batch when Exchange throttles the account', async () => {
    const first = { ...event, id: 'first', isCancelled: true, changeKey: 'a' };
    const stale = { ...first, id: 'stale' };
    const denied = { ...first, id: 'denied' };
    const last = { ...first, id: 'last' };
    const { service } = setup(first);
    remote.fetchCalendarView.mockResolvedValue([first, stale, denied, last]);
    await service.syncNow();
    remote.deleteCancelled
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new OwaError('server', 'throttled', 429));
    const result = await service.deleteCancelled(
        [first, { ...stale, changeKey: 'old' }, denied, last],
        vi.fn(),
    );
    expect(remote.deleteCancelled.mock.calls.map(([id]) => String(id))).toEqual([
        'first',
        'denied',
    ]);
    expect(result).toEqual({ removed: 1, failed: 3 });
});

it('removes a whole cancelled series although each removal changes the keys of the others', async () => {
    const first = {
        ...event,
        id: 'first',
        isCancelled: true,
        changeKey: 'a',
        isRecurring: true,
        seriesId: 'alpha',
    };
    const second = { ...first, id: 'second' };
    const other = { ...first, id: 'other', seriesId: 'beta' };
    const { service } = setup(first);
    remote.fetchCalendarView.mockResolvedValue([first, second, other]);
    await service.syncNow();
    remote.deleteCancelled.mockClear();
    remote.deleteCancelled.mockResolvedValue(undefined);
    const result = await service.deleteCancelled([first, second, other], vi.fn());
    expect(result).toEqual({ removed: 3, failed: 0 });
    // Only the version that our own removal has changed is not required any more.
    expect(remote.deleteCancelled.mock.calls.map(([id, key]) => [id, key] as unknown)).toEqual([
        ['first', 'a'],
        ['second', undefined],
        ['other', 'a'],
    ]);
});
it('still requires the approved version when the first removal of a series failed', async () => {
    const first = {
        ...event,
        id: 'first',
        isCancelled: true,
        changeKey: 'a',
        seriesId: 'alpha',
    };
    const second = { ...first, id: 'second' };
    const { service } = setup(first);
    remote.fetchCalendarView.mockResolvedValue([first, second]);
    await service.syncNow();
    remote.deleteCancelled.mockReset();
    remote.deleteCancelled.mockRejectedValueOnce(new Error('changed'));
    remote.deleteCancelled.mockResolvedValue(undefined);
    await service.deleteCancelled([first, second], vi.fn());
    expect(remote.deleteCancelled.mock.calls[1].slice(0, 2)).toEqual(['second', 'a']);
});
