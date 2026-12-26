// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { ChangePanel } from '../src/renderer/change-panel';
import { Popup } from '../src/renderer/popup';
import { invitationGroups } from '../src/shared/invitation-groups';
import { trayPresentation } from '../src/shared/status';

import { demo, element, press, tick } from './demoScreen';
import { meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

const first = {
    ...meeting,
    isRecurring: true,
    seriesId: 'abc',
    changeKey: 'ck',
    responseType: 'notResponded' as const,
};
const second = { ...first, id: 'next', title: 'Changed subject' };
it('requires a series id and the same account, never the subject', () => {
    const others = [
        { ...first, accountId: 'other' },
        { ...first, seriesId: ' ' },
        { ...first, isRecurring: false },
        { ...first, seriesId: undefined },
    ];
    const rows = invitationGroups([first, ...others, second], (e) => e);
    expect(rows).toEqual([[first, second], ...others.map((e) => [e])]);
});
it('counts one invitation and opens the selected occurrence in the popup', async () => {
    const { snap } = await demo('lang=en');
    const end = new Date(Date.now() + 3_600_000).toISOString();
    snap.events = [
        { ...first, end },
        { ...second, end },
    ];
    expect(trayPresentation(snap.events, new Date()).invites).toBe(1);
    await render(h(Popup, { snap }));
    await press('.invites-head');
    expect(element('.invitation-series summary').textContent).toContain('Series ×2');
    await press('.invitation-series summary');
    await tick(1);
    await press('.invite-item', 1);
    expect(document.body.textContent).toContain('Entire series');
});
it('keeps moved and cancelled rows separate from a grouped invitation', async () => {
    const { snap } = await demo('lang=en');
    const end = new Date(Date.now() + 3_600_000).toISOString();
    snap.events = [
        { ...first, end },
        { ...second, end },
        { ...first, id: 'c', isCancelled: true, end },
    ];
    snap.calendarChanges = snap.events.map((event, i) => ({
        id: event.id,
        kind: i === 2 ? 'cancelled' : 'invited',
        token: i + 1,
    }));
    await render(h(ChangePanel, { snap }));
    expect(element('.invitation-series summary').textContent).toContain('Series ×2');
    expect(document.querySelectorAll('main > section')).toHaveLength(1);
});

it('mounts only the visible page and lazily loads the expanded dates', async () => {
    const { snap } = await demo('lang=en');
    const end = new Date(Date.now() + 3_600_000).toISOString();
    snap.events = Array.from({ length: 111 }, (_, i) => ({
        ...first,
        id: String(i),
        end,
        seriesId: i < 60 ? 'one' : String(i),
    }));
    await render(h(Popup, { snap }));
    await press('.invites-head');
    expect(document.querySelectorAll('.invite-item')).toHaveLength(49);
    expect(document.querySelector('.invitation-series .invite-item')).toBeNull();
    await press('.invitation-series summary');
    await tick(1);
    expect(document.querySelectorAll('.invitation-series .invite-item')).toHaveLength(50);
    await press('.invitation-series .meeting-pages button', 1);
    expect(document.querySelectorAll('.invitation-series .invite-item')).toHaveLength(10);
    await press('.invites > .meeting-pages button', 1);
    expect(document.querySelectorAll('.invite-item')).toHaveLength(2);
});

it('keeps the popup series expanded when the first occurrence is answered', async () => {
    const { snap } = await demo('lang=en');
    const events = [first, second, { ...first, id: 'third' }].map((e) => ({
        ...e,
        end: new Date(Date.now() + 3_600_000).toISOString(),
    }));
    await render(h(Popup, { snap: { ...snap, events } }));
    await press('.invites-head');
    await press('.invitation-series summary');
    await tick(1);
    expect(document.querySelectorAll('.invite-item')).toHaveLength(3);
    await render(
        h(Popup, {
            snap: {
                ...snap,
                events: [{ ...events[0], responseType: 'accepted' }, ...events.slice(1)],
            },
        }),
    );
    await tick(1);
    expect(document.querySelectorAll('.invite-item')).toHaveLength(2);
});

it('does not claim the list is empty while the next page is arriving', async () => {
    const { snap } = await demo('lang=en');
    snap.events = [{ ...first, end: new Date(Date.now() + 1000).toISOString() }, second];
    snap.calendarChanges = [{ kind: 'invited', id: first.id, token: 1 }];
    snap.hiddenCalendarChanges = 1;
    await render(h(ChangePanel, { snap }));
    expect(document.body.textContent).toContain('1 more.');
    await tick(16_000);
    expect(document.body.textContent).not.toContain('No new changes');
    expect(document.body.textContent).not.toContain('Dismiss displayed');
    expect(document.body.textContent).toContain('Refreshing changes');

    await render(
        h(ChangePanel, {
            snap: {
                ...snap,
                calendarChanges: [{ kind: 'invited', id: second.id, token: 2 }],
                hiddenCalendarChanges: 0,
            },
        }),
    );
    expect(document.body.textContent).toContain(second.title);
});
