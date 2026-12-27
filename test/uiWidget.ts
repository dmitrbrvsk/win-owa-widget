import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, vi } from 'vitest';

import { dict } from '../src/shared/i18n';
import { type CalendarEvent, type Snapshot } from '../src/shared/types';

import { connectedSettings } from './connectedSettings';

export const t = dict('en');

/** What the address fields ask for: nobody is known and the directory finds no one. */
export const noDirectory = {
    getFrequent: async () => ({ people: [], places: [] }),
    resolvePeople: async () => [],
};

export const meeting: CalendarEvent = {
    id: 'review',
    accountId: 'work',
    title: 'Review',
    start: '2027-01-11T10:00:00+03:00',
    end: '2027-01-11T11:00:00+03:00',
    platform: 'generic',
    isAllDay: false,
    isRecurring: false,
    isCancelled: false,
    isOrganizer: false,
    responseType: 'accepted',
    categories: [],
};

export function snapshot(): Snapshot {
    return {
        settings: { ...connectedSettings(), language: 'en' },
        selectedAccountId: 'work',
        participantGroups: { account: 'work', groups: [] },
        demo: false,
        version: 'test',
        logPath: '',
        taskbarLight: false,
        events: [],
        noteIds: [],
        sync: { phase: 'ok' },
    };
}

let root: ReturnType<typeof createRoot> | undefined;
const originalTitle = document.title;

afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
    document.title = originalTitle;
    vi.useRealTimers();
    vi.resetAllMocks();
    vi.unstubAllGlobals();
});

export async function render(view: ReactNode) {
    if (!root) {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const container = document.createElement('div');
        document.body.append(container);
        root = createRoot(container);
    }
    await act(async () => root?.render(view));
}

export function button(label: string) {
    const found = Array.from(document.querySelectorAll('button')).find(
        (item) => item.textContent.trim() === label || item.getAttribute('aria-label') === label,
    );
    if (!found) throw new Error(`Missing button: ${label}`);
    return found;
}

export async function click(label: string) {
    await act(async () => button(label).click());
}

export async function check(selector: string) {
    await act(async () => document.querySelector<HTMLInputElement>(selector)!.click());
}

// Use the native setter so React observes an edit instead of a programmatic value assignment.
export async function typeText(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const proto =
        field instanceof HTMLInputElement
            ? HTMLInputElement.prototype
            : HTMLTextAreaElement.prototype;
    await act(async () => {
        Reflect.set(proto, 'value', value, field);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

export async function key(target: EventTarget, name: string, ctrlKey = false) {
    await act(async () => {
        target.dispatchEvent(
            new KeyboardEvent('keydown', { key: name, ctrlKey, bubbles: true, cancelable: true }),
        );
    });
}
