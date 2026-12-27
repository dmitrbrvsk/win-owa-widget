// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/popup';

import { demo, element, press, tick } from './demoScreen';
import { click, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

/** Whether the page holds its window open, so the idle release does not take the text with it. */
function held() {
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    return unload.defaultPrevented;
}

async function card() {
    const { snap } = await demo();
    await render(h(Popup, { snap }));
    await press('.banner .name');
    await tick();
}

it('holds the popup while a reply is being written', async () => {
    // Arrange
    await card();
    await click(t.replyWithComment);
    const opened = held();

    // Act
    await typeText(element<HTMLTextAreaElement>('.reply-panel textarea'), 'Running late');

    // Assert
    expect([opened, held()]).toEqual([false, true]);
});

it.each([
    ['a checklist item', '.extra-task-entry input'],
    ['a material link', '.preparation-link-editor input'],
])('holds the popup while %s is being typed', async (_name, field) => {
    // Arrange
    await card();
    await press('.preparation-card > summary');
    await tick();
    const opened = held();

    // Act
    await typeText(element<HTMLInputElement>(field), 'Agenda');

    // Assert
    expect([opened, held()]).toEqual([false, true]);
});

it('shows how old the data is next to a connection error', async () => {
    // Arrange
    const { snap } = await demo();
    const lastSuccess = new Date(Date.now() - 25 * 60_000).toISOString();

    // Act
    await render(
        h(Popup, {
            snap: {
                ...snap,
                sync: {
                    ...snap.sync,
                    phase: 'error',
                    errorKind: 'network',
                    error: 'Offline',
                    lastSuccess,
                },
            },
        }),
    );

    // Assert
    expect(element('.foot').textContent).toContain(t.syncedAgo('25 min'));
});
