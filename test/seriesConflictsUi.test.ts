// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { SeriesConflicts } from '../src/renderer/series-conflicts';
import * as conflicts from '../src/shared/conflicts';
import { conflictsOf, seriesConflicts } from '../src/shared/conflicts';
import { invitationIndex } from '../src/shared/invitation-index';

import { meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

const now = new Date('2027-01-11T06:00:00Z');
const first = {
    ...meeting,
    isRecurring: true,
    seriesId: 'abc',
    responseType: 'notResponded' as const,
};
const later = { ...first, id: 'later', start: '2027-01-18T07:00:00Z', end: '2027-01-18T08:00:00Z' };
const busy = {
    ...later,
    id: 'busy',
    accountId: 'personal',
    responseType: 'accepted' as const,
    title: 'Doctor',
};
const events = [
    first,
    later,
    busy,
    { ...busy, id: 'also', title: 'Interview' },
    { ...busy, id: 'cancelled', isCancelled: true },
    { ...busy, id: 'free', showAs: 'free' as const },
    { ...later, id: 'skip', responseType: 'declined' as const },
    { ...later, id: 'skip2', isCancelled: true },
    { ...first, id: 'old', end: now.toISOString() },
    { ...meeting, id: 'touch', start: first.end, end: later.start },
];

it('counts two overlaps on one occurrence once across accounts and skips inactive dates', () => {
    const result = seriesConflicts(first, events, now)!;
    expect(result.total).toBe(2);
    expect(result.collisions.map((c) => c.event.id)).toEqual(['later']);
    expect(result.collisions[0].conflicts.map((c) => c.id)).toEqual(['busy', 'also']);
    expect(seriesConflicts(meeting, events, now)).toBeUndefined();
    expect(seriesConflicts(first, events, new Date('2028-01-01'))).toBeUndefined();
    expect(
        seriesConflicts(first, [first, { ...first, id: 'other', responseType: 'accepted' }], now)
            ?.collisions,
    ).toEqual([]);
});
it('shows loaded coverage and names in the expanded series, even with no clash today', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const details = vi.spyOn(conflicts, 'seriesConflicts');
    await render(h(SeriesConflicts, { event: first, events, lang: 'en' }));
    expect(document.body.textContent).toContain('1 of 2 loaded');
    const toggle = async (open: boolean) => {
        const panel = document.querySelector('details')!;
        await act(async () => {
            panel.open = open;
            panel.dispatchEvent(new Event('toggle'));
        });
    };
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(details).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('Doctor');
    await toggle(true);
    expect(details).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain('Doctor, Interview');
    await toggle(false);
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(document.body.textContent).not.toContain('Doctor');
    expect(details).toHaveBeenCalledOnce();
    details.mockRestore();
    await render(h(SeriesConflicts, { event: first, events: [first], lang: 'ru', compact: true }));
    expect(document.body.textContent).toContain('0 из 1');
    await render(h(SeriesConflicts, { event: meeting, events, lang: 'ru' }));
    expect(document.body.textContent).toBe('');
});

it('uses the same series exclusion in the individual date and the summary', () => {
    const moved = { ...first, id: 'moved', responseType: 'accepted' as const };
    const other = { ...moved, id: 'other', accountId: 'another' };
    expect(conflictsOf(first, [first, moved])).toEqual([]);
    expect(conflictsOf(first, [first, moved, other])).toEqual([other]);
    expect(seriesConflicts(first, [first, moved, other], now)?.collisions[0].conflicts).toEqual([
        other,
    ]);
    expect(conflictsOf({ ...first, seriesId: '' }, [moved])).toEqual([moved]);
});

it('matches indexed counts to detailed conflicts, including touching boundaries', () => {
    const index = invitationIndex(events);
    expect(index.summary(first, now)).toEqual({ total: 2, conflicts: 1 });
    for (const event of events)
        expect(index.overlaps(event)).toBe(conflictsOf(event, events).length > 0);
    expect(index.summary(meeting, now)).toBeUndefined();
    expect(index.summary(first, new Date('2028-01-01'))).toBeUndefined();
});
