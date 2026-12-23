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
