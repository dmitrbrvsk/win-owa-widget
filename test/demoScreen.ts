import { act } from 'react';
import { afterAll, afterEach, vi } from 'vitest';

import { api as rendererApi } from '../src/renderer/api';
import { mockApi } from '../src/renderer/browser-demo-api';

const dialog = HTMLDialogElement.prototype;
if (!dialog.showModal) {
    dialog.showModal = function showModal() {
        this.open = true;
    };
    dialog.close = function close() {
        this.open = false;
    };
    afterAll(() => {
        Reflect.deleteProperty(dialog, 'showModal');
        Reflect.deleteProperty(dialog, 'close');
    });
}
if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    afterAll(() => {
        Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    });
}
const subscriptions: Array<() => void> = [];
afterEach(() => {
    for (const remove of subscriptions.splice(0)) remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    history.replaceState(null, '', '/');
});
export async function demo(query = 'lang=en') {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 11, 9, 0));
    vi.stubGlobal(
        'ResizeObserver',
        class {
            observe = vi.fn();
            disconnect = vi.fn();
        },
    );
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    vi.stubGlobal(
        'confirm',
        vi.fn(() => true),
    );
    history.replaceState(null, '', `/?${query}`);
    const add = vi.spyOn(window, 'addEventListener');
    const api = Object.assign(rendererApi, mockApi());
    for (const [type, listener] of add.mock.calls) {
        subscriptions.push(() => window.removeEventListener(type, listener));
    }
    add.mockRestore();
    const snap = await api.getSnapshot();
    return { api, snap };
}
export async function tick(ms = 1000) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

export function element<T extends HTMLElement = HTMLElement>(selector: string, index = 0) {
    const found = document.querySelectorAll<T>(selector)[index];
    if (!found) throw new Error(`Missing element: ${selector}`);
    return found;
}
export async function press(selector: string, index = 0) {
    await act(async () => element(selector, index).click());
}
export async function choose(selector: string, value: string, index = 0) {
    const field = element<HTMLSelectElement>(selector, index);
    await act(async () => {
        field.value = value;
        field.dispatchEvent(new Event('change', { bubbles: true }));
    });
}
