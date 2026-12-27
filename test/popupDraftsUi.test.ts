// @vitest-environment jsdom
import { act, createElement as h } from 'react';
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

it.each(['onPopupShown', 'onPaletteRequested'] as const)(
    'keeps an unfinished reply when the popup is brought back (%s)',
    async (event) => {
        // Arrange
        const { api, snap } = await demo();
        let bringBack = () => {};
        vi.spyOn(api, event).mockImplementation((listener: () => void) => {
            bringBack = listener;
            return () => {};
        });
        await render(h(Popup, { snap }));
        await press('.banner .name');
        await tick();
        await click(t.replyWithComment);
        await typeText(element<HTMLTextAreaElement>('.reply-panel textarea'), 'Running late');

        // Act
        await act(async () => bringBack());

        // Assert
        expect(element<HTMLTextAreaElement>('.reply-panel textarea').value).toBe('Running late');
    },
);

it('closes a card with nothing unfinished when the popup is opened again', async () => {
    // Arrange
    const { api, snap } = await demo();
    let bringBack = () => {};
    vi.spyOn(api, 'onPopupShown').mockImplementation((listener: () => void) => {
        bringBack = listener;
        return () => {};
    });
    await render(h(Popup, { snap }));
    await press('.banner .name');
    await tick();

    // Act
    await act(async () => bringBack());

    // Assert
    expect(document.querySelector('.detail')).toBeNull();
});

it('keeps the day of a card with unfinished input when the popup is opened again', async () => {
    // Arrange
    const { api, snap } = await demo();
    let bringBack = () => {};
    vi.spyOn(api, 'onPopupShown').mockImplementation((listener: () => void) => {
        bringBack = listener;
        return () => {};
    });
    const openCalendar = vi.spyOn(api, 'openCalendar').mockResolvedValue();
    await render(h(Popup, { snap }));
    await press(`button[title="${t.nextDay}"]`);
    await press('.timeline-meeting-main');
    await tick();
    await typeText(element<HTMLInputElement>('input[aria-label="New task"]'), 'Send the notes');

    // Act
    await act(async () => bringBack());
    await press('.detail button[aria-label="Expand calendar"]');

    // Assert
    expect(openCalendar.mock.calls[0][0]).toMatchObject({ day: '2027-01-12' });
});
