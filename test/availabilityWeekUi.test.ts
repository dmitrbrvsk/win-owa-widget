// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Availability } from '../src/renderer/availability';
import { firstOpenWeek } from '../src/shared/availability-slots';

import { demo, element, press, tick } from './demoScreen';
import { button, render, t } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([
    ['Monday morning', new Date(2027, 0, 11, 9), new Date(2027, 0, 11)],
    ['Friday before the day ends', new Date(2027, 0, 15, 19, 59), new Date(2027, 0, 11)],
    ['Friday evening', new Date(2027, 0, 15, 20), new Date(2027, 0, 18)],
    ['Sunday', new Date(2027, 0, 17, 12), new Date(2027, 0, 18)],
])('opens on the week with working time left: %s', (_name, now, monday) => {
    expect(firstOpenWeek(now, 20)).toEqual(monday);
});

async function open(now: Date) {
    const { snap } = await demo();
    vi.setSystemTime(now);
    await render(h(Availability, { snap }));
    await tick();
}

it('starts the search on the next week at the weekend', async () => {
    // Arrange, Act
    await open(new Date(2027, 0, 16, 12));

    // Assert
    expect(element('.av-week').textContent).toContain('18');
    expect(button(t.availThisWeek).hasAttribute('disabled')).toBe(false);
});

it('offers the next week when this one has no time left', async () => {
    // Arrange
    await open(new Date(2027, 0, 11, 9));
    await press('.av-nav .btn.compact');
    vi.setSystemTime(new Date(2027, 0, 16, 12));
    await tick(60_000);
    const week = element('.av-week').textContent;

    // Act
    await press('.av-empty button');
    await tick();

    // Assert
    expect(element('.av-week').textContent).not.toBe(week);
});
