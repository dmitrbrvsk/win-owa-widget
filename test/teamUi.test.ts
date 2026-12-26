// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { TeamPanel } from '../src/renderer/team-panel';

import { choose, demo, element, press, tick } from './demoScreen';
import { render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

const emails = ['one@example.org', 'two@example.org'];
it.each(['en', 'ru'])(
    'refreshes team availability, restores selection and picks members in %s',
    async (lang) => {
        // Arrange
        const { snap, api } = await demo(`lang=${lang}`);
        const load = vi.spyOn(api, 'getAvailability').mockRejectedValueOnce(new Error('offline'));
        const pick = vi.fn();
        await render(h(TeamPanel, { snap, emails, pick }));
        await press('button');

        // Act
        await tick(400);
        const initial = element('[role=alert]').textContent;
        await press('dialog .schedule-line button.btn');
        await tick(121_000);
        await press('dialog .schedule-block button');
        await press('dialog .schedule-block button');
        await press('label.team-member input');
        await press('label.team-member input');
        await press('dialog .schedule-block .primary');

        // Assert
        expect(initial).toBe('offline');
        expect(load.mock.calls.length).toBeGreaterThanOrEqual(3);
        expect(pick.mock.calls[0][0]).toEqual(expect.arrayContaining(emails));
        expect(document.querySelector('dialog')).toBeNull();
    },
);

it.each(['en', 'ru'])('explains empty team setup in %s', async (lang) => {
    // Arrange
    const { snap } = await demo(`lang=${lang}`);
    await render(h(TeamPanel, { snap, emails: [], pick: vi.fn() }));

    // Act
    await press('button');
    await choose('dialog select', '');
    const message = element('dialog').textContent;
    await press('dialog .icon-btn');

    // Assert
    expect(message).toContain(lang === 'ru' ? 'Добавьте людей' : 'Add people');
    expect(document.querySelector('dialog')).toBeNull();
});
