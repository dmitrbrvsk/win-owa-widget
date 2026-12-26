// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { InvitationImpact } from '../src/renderer/invitation-impact';

import { demo } from './demoScreen';
import { render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it('shows the projection only for pending invitations and hides it in privacy mode', async () => {
    const { snap } = await demo();
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
    const event = {
        ...snap.events[0],
        changeKey: 'a',
        isOrganizer: false,
        isAllDay: false,
        isCancelled: false,
        responseType: 'notResponded' as const,
        showAs: 'busy' as const,
        start: start.toISOString(),
        end: new Date(+start + 3_600_000).toISOString(),
    };
    const details = {
        self: 'a@b.ru',
        attendees: [
            { email: 'A@b.ru', kind: 'optional' as const, name: 'A', response: event.responseType },
        ],
    };
    const props = { snap: { ...snap, events: [event] }, event, details, ru: true, now };
    await render(h(InvitationImpact, props));
    expect(document.body.textContent).toContain('Участие необязательно');
    expect(document.body.textContent).toContain('Нет описания');
    expect(document.body.textContent).toContain('Свободное окно');
    await render(h(InvitationImpact, { ...props, ru: false, details: null }));
    expect(document.body.textContent).toContain('Over lunch');
    await render(
        h(InvitationImpact, {
            ...props,
            snap: { ...snap, demo: false, sync: { phase: 'error' }, accounts: [] },
        }),
    );
    expect(document.body.textContent).toContain('Обновите');
    await render(
        h(InvitationImpact, {
            ...props,
            snap: { ...snap, settings: { ...snap.settings, privacyMode: true } },
        }),
    );
    expect(document.body.textContent).not.toContain('Если принять');
});
