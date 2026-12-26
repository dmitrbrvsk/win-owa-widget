// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { WatchPanel } from '../src/renderer/watch-panel';

import { demo, element, press } from './demoScreen';
import { click, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

const input = {
    start: '2027-01-11T00:00:00Z',
    end: '2027-01-15T00:00:00Z',
    minutes: 30,
    from: 9,
    until: 18,
    weekends: false,
    buffer: 0,
    skipLunch: true,
    emails: [],
};
it.each([true, false])(
    'displays failed watches and sends the original offer for skip and draft (%s)',
    async (ru) => {
        // Arrange
        const { api } = await demo();
        const found = Date.now() + 3_600_000;
        const rows = [
            { ...input, id: 1, found },
            { ...input, id: 2, failed: true },
        ];
        const watch = vi.spyOn(api, 'watchSlots').mockResolvedValue(rows);
        await render(h(WatchPanel, { input, ru, pending: false }));
        await press('button');

        // Act
        await click(ru ? 'Пропустить' : 'Skip');
        await click(ru ? 'Создать встречу' : 'Create meeting');
        await click(ru ? 'Остановить' : 'Stop');
        const actions = watch.mock.calls.map(([a]) => a);

        // Assert
        expect(actions).toContainEqual({ kind: 'draft', id: 1, offered: found });
        expect(actions).toContainEqual({ kind: 'skip', id: 1, offered: found });
        expect(actions).toContainEqual({ kind: 'stop', id: 1 });
        expect(element('dialog').textContent).toContain(
            ru ? 'Повтор через 5 минут' : 'Retrying in 5 minutes',
        );
    },
);

it('shows polling and action errors and allows editing the time limit', async () => {
    // Arrange
    const { api } = await demo();
    vi.spyOn(api, 'watchSlots').mockRejectedValue(new Error('offline'));
    await render(
        h(WatchPanel, {
            input: { ...input, emails: ['person@example.org'] },
            ru: false,
            pending: false,
        }),
    );

    // Act
    await press('button');
    const failed = element('[role=alert]').textContent;
    await typeText(element<HTMLInputElement>('.schedule-limit'), '');
    await click('Start watching');

    // Assert
    expect(failed).toBe('offline');
    expect(element('[role=alert]').textContent).toBe('offline');
});
