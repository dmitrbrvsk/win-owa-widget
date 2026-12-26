// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { ChangePanel } from '../src/renderer/ChangePanel';
import { Popup } from '../src/renderer/Popup';
import { invitationGroups } from '../src/shared/invitationGroups';
import { trayPresentation } from '../src/shared/status';

import { demo, element, press } from './demoScreen';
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
