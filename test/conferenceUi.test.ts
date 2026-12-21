// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Conference } from '../src/renderer/Conference';

import { choose, demo, element, press } from './demoScreen';
import { render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

const url = 'https://example.org/room';
it.each([true, false])(
    'saves, attaches and forgets a personal link in the current locale (%s)',
    async (ru) => {
        // Arrange
        const { api } = await demo();
        const insert = vi.fn();
        const props = { source: 'one', body: '', location: '', ru, insert, demo: true };
        await render(h(Conference, props));

        // Act
        await press('.form-row button');
        await typeText(element<HTMLInputElement>('dialog input'), url);
        await press('dialog .primary');
        await press('.form-row button');
        const other = await api.conference({ kind: 'get' }, 'two');
        await render(h(Conference, { ...props, body: url }));
        const { disabled } = element<HTMLButtonElement>('.form-row button');
        await press('.form-row button', 1);
        await press('.schedule-block button', 1);
        const saved = await api.conference({ kind: 'get' }, 'one');

        // Assert
        expect(insert).toHaveBeenCalledExactlyOnceWith(url);
        expect(other).toBeNull();
        expect(disabled).toBe(true);
        expect(saved).toBeNull();
    },
);

it.each([
    [true, true],
    [false, false],
] as const)(
    'creates a Talk room after valid settings and allows retry after an error (%s)',
    async (ru, browser) => {
        // Arrange
        await demo();
        const insert = vi.fn();
        await render(h(Conference, { body: '', location: '', ru, insert, demo: browser }));

        // Act
        await press('.form-row button');
        await choose('dialog select', 'ktalk');
        const field = element<HTMLInputElement>('dialog input');
        await typeText(field, 'example.org');
        await press('dialog .primary');
        const error = element('dialog [role=alert]').textContent;
        await typeText(field, 'team.ktalk.ru');
        if (!browser)
            await typeText(element<HTMLInputElement>('dialog input', 1), 'talkusr.fixture000');
        await press('dialog .primary');
        await press('.form-row button');

        // Assert
        expect(error).toContain('team.ktalk.ru');
        expect(insert).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/demo\.ktalk\.ru\//));
        expect(document.querySelector('dialog')).toBeNull();
    },
);

it('shows load failures outside the conference dialog', async () => {
    // Arrange
    const { api } = await demo();
    vi.spyOn(api, 'conference').mockRejectedValue(new Error('load failed'));

    // Act
    await render(h(Conference, { body: '', location: '', ru: false, insert: vi.fn(), demo: true }));

    // Assert
    expect(element('[role=alert]').textContent).toBe('load failed');
});
