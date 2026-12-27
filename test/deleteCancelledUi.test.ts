// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/calendar';
import { Popup } from '../src/renderer/popup';

import { demo, press, tick } from './demoScreen';
import { click, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([true, false])(
    'offers removal of cancelled meetings without touching active ones (all %s)',
    async (all) => {
        const { api, snap } = await demo();
        const event = snap.events.find((e) => e.title.startsWith('Design review'))!;
        event.isCancelled = true;
        event.changeKey = 'key';
        const another = {
            ...event,
            id: 'another',
            title: 'Another',
            start: '2027-01-12T10:00:00Z',
            end: '2027-01-12T11:00:00Z',
        };
        snap.events.push(another);
        const remove = vi
            .spyOn(api, 'deleteCancelled')
            .mockResolvedValue({ removed: all ? 2 : 1, failed: 0 });
        await render(h(Calendar, { snap }));
        await press('.timeline-meeting-main', 1);
        await tick();
        expect(document.querySelector('.rsvp')).toBeNull();
        await click(all ? 'Remove all cancelled' : 'Remove from calendar');
        expect(remove).toHaveBeenCalledWith(event.id, all);
    },
);
it('deletes only the cancelled meeting in the demo account', async () => {
    const { api, snap } = await demo();
    const target = snap.events.find((e) => e.isCancelled)!;
    expect(await api.deleteCancelled(target.id, true)).toMatchObject({ removed: 1 });
    const next = await api.getSnapshot();
    expect(next.events.some((e) => e.id === target.id)).toBe(false);
    expect(next.events).toHaveLength(snap.events.length - 1);
});

it('dismisses the removed meeting in a single-calendar popup without a registry', async () => {
    const { snap } = await demo();
    const selected = snap.events.find((e) => e.isCancelled)!;
    const initial = { ...snap, accounts: undefined };
    await render(h(Popup, { snap: initial }));
    await press('.blk.cancelled .timeline-meeting-main');
    await tick();
    expect(document.querySelector('.detail')).toBeTruthy();
    await click('Remove from calendar');
    await tick();
    expect(document.querySelector('.detail')).toBeNull();
    await render(
        h(Popup, { snap: { ...initial, events: snap.events.filter((e) => e.id !== selected.id) } }),
    );
    await tick();
    expect(document.querySelector('.detail')).toBeNull();
});

it.each([
    [0, true],
    [1, false],
])(
    'lets the removal report go by itself only when nothing failed (%i failed)',
    async (failed, gone) => {
        const { api, snap } = await demo();
        vi.spyOn(api, 'deleteCancelled').mockResolvedValue({ removed: 1, failed });
        await render(h(Popup, { snap }));
        await press('.blk.cancelled .timeline-meeting-main');
        await tick();
        await click('Remove from calendar');
        await tick(3000);
        expect(document.querySelector('.toast') === null).toBe(gone);
    },
);
