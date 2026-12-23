// @vitest-environment jsdom
import { act } from 'react';
import { type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { type OwaApi, type Snapshot } from '../src/shared/types';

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

it.each([
    ['calendar', false],
    ['create', false],
    ['calendar', true],
    ['create', true],
] as const)(
    'restores the %s draft after privacy only for its owner (owner changed=%s)',
    async (route, changed) => {
        const { api } = await demo('lang=ru');
        let revision = 1;
        const withOwner = (snap: Snapshot): Snapshot => ({
            ...snap,
            demo: false,
            primaryAccountId: 'work',
            selectedAccountId: 'work',
            accounts: [
                {
                    id: 'work',
                    label: 'Work',
                    visible: true,
                    color: '#123456',
                    phase: 'ok',
                    ownerRevision: revision,
                },
            ],
        });
        const getSnapshot = api.getSnapshot.bind(api);
        const onSnapshot = api.onSnapshot.bind(api);
        api.getSnapshot = async () => withOwner(await getSnapshot());
        api.onSnapshot = (receive) =>
            onSnapshot((snap) => receive('sequence' in snap ? snap : withOwner(snap)));
        vi.useRealTimers();
        await start(route, api);
        if (route === 'calendar')
            await act(async () =>
                document
                    .querySelector<HTMLButtonElement>(
                        '[aria-label="Написать письмо и открыть исходящие"]',
                    )!
                    .click(),
            );
        const selector = route === 'create' ? '#cm-title' : '.outbox textarea';
        const field = () =>
            document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
        const input = field()!;
        await act(async () => {
            Reflect.set(Object.getPrototypeOf(input), 'value', 'Draft QA', input);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(input.value).toBe('Draft QA');
        const privacy = async (enabled: boolean) => {
            await act(async () => api.setPrivacyMode(enabled));
            await act(async () => vi.dynamicImportSettled());
        };
        await privacy(true);
        expect(document.querySelector('.private-calendar')).toBeTruthy();
        expect(field()).toBeNull();
        if (changed) revision += 1;
        await privacy(false);
        if (changed && route === 'calendar') expect(field()).toBeNull();
        else expect(field()?.value).toBe(changed ? '' : 'Draft QA');
    },
);
