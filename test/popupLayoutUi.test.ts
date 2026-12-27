// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/popup';

import { demo, element } from './demoScreen';
import { render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

async function popup() {
    const { snap } = await demo();
    await render(h(Popup, { snap }));
}

it('shows the next meeting, then the secondary cards, then the day', async () => {
    // Arrange, Act
    await popup();
    const blocks = Array.from(element('.popup-scroll').children, (block) => block.classList[0]);

    // Assert
    expect(blocks.indexOf('banner')).toBe(0);
    expect(blocks.indexOf('popup-tools')).toBe(1);
    expect(blocks.indexOf('timeline')).toBeGreaterThan(1);
});

it.each(['.favorites-card', '.focus-card'])(
    'keeps %s folded until it is asked for',
    async (card) => {
        // Arrange, Act
        await popup();

        // Assert
        expect(element<HTMLDetailsElement>(`.popup-tools > details${card}`).open).toBe(false);
    },
);

it('says what the number in the daily briefing counts', async () => {
    // Arrange, Act
    await popup();

    // Assert
    expect(element('.briefing-summary-totals').textContent).toMatch(/\d+ meetings?/);
});

it('does not repeat the meeting on the banner among the favorites', async () => {
    // Arrange
    const data = await demo();
    await render(h(Popup, { snap: data.snap }));
    const title = element('.banner .name').textContent;
    const next = data.snap.events.find((e) => e.title === title && Date.parse(e.end) > Date.now())!;
    const events = data.snap.events.map((e) => ({ ...e, favorite: e.id === next.id }));

    // Act
    await render(h(Popup, { snap: { ...data.snap, events } }));

    // Assert
    expect(document.querySelector('.favorites-card')).toBeNull();
});

it('offers Focus Time only when the day has a gap for it', async () => {
    // Arrange
    const { snap } = await demo();
    const at = (hour: number) => new Date(2027, 0, 11, hour).toISOString();
    const busy = { ...snap.events.find((e) => !e.isAllDay)!, start: at(8), end: at(23) };

    // Act
    await render(h(Popup, { snap: { ...snap, events: [busy] } }));

    // Assert
    expect(document.querySelector('.focus-card')).toBeNull();
});

it('leaves the briefing folded in the popup, so the schedule stays in sight', async () => {
    // Arrange, Act
    const { snap } = await demo();
    await render(h(Popup, { snap }));

    // Assert
    expect(element<HTMLDetailsElement>('.popup-tools .briefing-card').open).toBe(false);
});
