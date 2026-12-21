// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Stats } from '../src/renderer/Stats';
import { type CalendarEvent } from '../src/shared/types';

import { demo, element, tick } from './demoScreen';
import { click, render, t } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([
    ['This week', 7],
    ['Last week', 7],
    ['Last 4 weeks', 28],
    ['Last month', 31],
    ['This month', 31],
] as const)('shows daily totals and the comparison in %s', async (label, days) => {
    // Arrange
    const { snap } = await demo();
    await render(h(Stats, { snap }));

    // Act
    await click(label);
    await tick();

    // Assert
    expect(document.querySelectorAll('.st-col2')).toHaveLength(days);
    expect(element('.st-chart').classList.contains('dense')).toBe(days > 14);
    expect(element('.st-value').textContent).toMatch(/\d/);
    expect(document.body.textContent).toContain('Compared with previous period');
    expect(document.querySelector('.st-rows li')).toBeTruthy();
});

it('does not replace a newly selected period with a late response', async () => {
    // Arrange
    const { snap, api } = await demo();
    const pending = Promise.withResolvers<CalendarEvent[]>();
    const request = vi.spyOn(api, 'getStatsEvents').mockReturnValueOnce(pending.promise);
    await render(h(Stats, { snap }));
    await tick();

    // Act
    await click('Last 4 weeks');
    await tick();
    const inFlight = request.mock.calls.length;
    pending.resolve([]);
    await tick();

    // Assert
    expect(inFlight).toBe(1);
    expect(request).toHaveBeenCalledTimes(3);
    expect(document.querySelectorAll('.st-col2')).toHaveLength(28);
    expect(document.querySelector('.st-empty')).toBeNull();
});

it('allows retrying a failed fetch and keeps current data on comparison failure', async () => {
    // Arrange
    const { snap, api } = await demo();
    vi.spyOn(api, 'getStatsEvents')
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(new Error('comparison failed'));
    await render(h(Stats, { snap }));

    // Act
    await tick();
    const failed = document.body.textContent;
    await click('Refresh statistics');
    await tick();

    // Assert
    expect(failed).toContain('offline');
    expect(document.body.textContent).not.toContain('offline');
    expect(document.body.textContent).toContain(t.statsEmptyHint);
    expect(document.querySelector('.st-empty')).toBeTruthy();
});

it('downloads a CSV and releases the temporary blob URL', async () => {
    // Arrange
    const { snap } = await demo();
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const createObjectURL = vi.fn(() => 'blob:stats');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
    await render(h(Stats, { snap }));
    await tick();

    // Act
    await click('Export CSV');
    await tick();

    // Assert
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(download).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:stats');
});
