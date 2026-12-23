// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/Calendar';
import { eventColor } from '../src/renderer/hooks';

import { demo, press, tick } from './demoScreen';
import { meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it('colors the timeline by the first assigned Outlook preset and shows each category in details', async () => {
    const { snap } = await demo();
    const event = snap.events.find((e) => e.title.startsWith('Design review'))!;
    event.localColor = undefined;
    event.categories = ['Custom', 'Budget', 'Travel'];
    event.categoryPresets = [-1, 7, 24];
    await render(h(Calendar, { snap }));
    const block =
        document.querySelectorAll<HTMLElement>('.timeline-meeting-main')[1].parentElement!;
    expect(block.style.getPropertyValue('--c')).toBe('#0078d4');
    await press('.timeline-meeting-main', 1);
    await tick();
    expect(document.querySelector('.detail')?.textContent).toContain('Budget');
    expect(document.querySelector('.detail')?.textContent).toContain('Travel');
});
it('retains explicit local overrides and maps 25 distinct presets', () => {
    const colors = Array.from({ length: 25 }, (_, i) =>
        eventColor({ ...meeting, categoryPresets: [i] }),
    );
    expect(new Set(colors).size).toBe(25);
    expect(eventColor({ ...meeting, categoryPresets: [2], localColor: 'red' })).toBe('#c64f62');
});
