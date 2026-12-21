// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { ExtraSettings } from '../src/renderer/ExtraSettings';

import { demo, element, press } from './demoScreen';
import { click, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each(['restored', 'unavailable'] as const)(
    'displays the storage state %s and lets the user adjust the reminder rules',
    async (recovery) => {
        // Arrange
        const { api, snap } = await demo();
        snap.extrasStorage = { nearLimit: true, recovery };
        const save = vi.spyOn(api, 'saveExtraPreferences');
        await render(h(ExtraSettings, { snap }));

        // Act
        const warnings = document.querySelectorAll('.msg.bad').length;
        await press('input[type=checkbox]');
        await typeText(element<HTMLInputElement>('input[type=number]'), '12');
        await press('input[type=checkbox]', 1);
        await press('details input[type=checkbox]');
        await typeText(
            element<HTMLInputElement>('input[placeholder="company.ru, example.org"]'),
            'example.org',
        );
        await click('Apply');

        // Assert
        expect(warnings).toBe(2);
        expect(save.mock.calls[0][1]).toMatchObject({
            normal: 12,
            mini: true,
            checks: { domains: 'example.org' },
        });
    },
);

it.each([true, false])(
    'handles unavailable and empty notification history (%s)',
    async (failed) => {
        // Arrange
        const { api, snap } = await demo();
        const history = vi.spyOn(api, 'getExtraHistory');
        if (failed) history.mockRejectedValue(new Error('missing'));
        else history.mockResolvedValue([]);
        await render(h(ExtraSettings, { snap }));

        // Act
        await click('Notification history');

        // Assert
        expect(document.body.textContent).toContain(failed ? 'missing' : 'No history');
    },
);
