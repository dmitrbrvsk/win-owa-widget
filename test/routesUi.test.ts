// @vitest-environment jsdom
import { act } from 'react';
import { type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { type OwaApi } from '../src/shared/types';

import { demo } from './demoScreen';

vi.hoisted(() => vi.stubGlobal('BROWSER_DEMO_BUILD', true));
let root: Root | undefined;
vi.mock(import('react-dom/client'), async (original) => {
    const react = await original();
    return {
        ...react,
        createRoot(container, options) {
            root = react.createRoot(container, options);
            return root;
        },
    };
});
const { theme } = document.documentElement.dataset;
afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    delete window.owa;
    document.body.replaceChildren();
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
});
async function start(route: string, api?: OwaApi, browser = false) {
    vi.resetModules();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('BROWSER_DEMO_BUILD', browser);
    if (api) window.owa = api;
    document.body.innerHTML = '<div id="root"></div>';
    history.replaceState(null, '', `/?lang=ru#/${route}`);
    await act(async () => {
        await import('../src/renderer/main');
    });
    await act(async () => {
        await vi.dynamicImportSettled();
    });
}
it.each([
    ['mini', '.mini-widget'],
    ['calendar', '.calendar-view'],
    ['welcome', '.welcome'],
    ['reminder', '[role=alertdialog]'],
    ['create', '.create'],
    ['availability', '.avail'],
    ['stats', '.stats'],
    ['private', '.private-calendar'],
    ['unknown', '.popup'],
])('mounts the %s route in the Russian demo', async (route, selector) => {
    // Arrange
    const { api } = await demo('lang=ru&theme=dark');
    vi.useRealTimers();

    // Act
    await start(route, api);

    // Assert
    expect(document.querySelector(selector)).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.querySelector('#root')?.textContent).toMatch(/[а-яё]/i);
});

it('prevents a private user from opening a draft through a URL', async () => {
    // Arrange
    const { api } = await demo();
    await api.setPrivacyMode(true);
    vi.useRealTimers();

    // Act
    await start('create?prefill=1', api);

    // Assert
    expect(document.querySelector('.private-calendar')).toBeTruthy();
    expect(document.querySelector('.create')).toBeNull();
    expect(document.body.textContent).not.toContain('Team stand-up');
});

it('renders a clear diagnostic if the preload bridge is unavailable', async () => {
    // Arrange
    vi.stubGlobal('BROWSER_DEMO_BUILD', false);

    // Act
    await start('calendar');

    // Assert
    expect(document.querySelector('[role=alert]')?.textContent).toContain('preload');
    expect(document.querySelector('.calendar-view')).toBeNull();
});

it('allows a browser build to render with no Electron bridge', async () => {
    // Arrange
    await demo();
    vi.useRealTimers();

    // Act
    await start('calendar', undefined, true);

    // Assert
    expect(document.querySelector('.calendar-view')).toBeTruthy();
    expect(document.body.textContent).toContain('OWA Widget');
});
