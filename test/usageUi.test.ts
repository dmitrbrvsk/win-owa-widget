// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Stats } from '../src/renderer/Stats';

import { demo, element, tick } from './demoScreen';
import { meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it.each(['en', 'ru'])(
    'recommends focus time and shorter recurring meetings under load in %s',
    async (lang) => {
        // Arrange
        const { api, snap } = await demo(`lang=${lang}`);
        const events = Array.from({ length: 5 }, (_, i) => ({
            ...meeting,
            id: String(i),
            isRecurring: true,
            start: new Date(2027, 0, 11 + i, 7).toISOString(),
            end: new Date(2027, 0, 11 + i, 20).toISOString(),
        }));
        vi.spyOn(api, 'getStatsEvents').mockResolvedValue(events);

        // Act
        await render(h(Stats, { snap }));
        await tick();

        // Assert
        expect(
            document.querySelectorAll('.insights-recommendations li').length,
        ).toBeGreaterThanOrEqual(4);
        expect(element('.insights-recommendations').textContent).toContain('60%');
    },
);
