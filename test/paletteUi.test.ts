// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/Popup';

import { demo, element, press, tick } from './demoScreen';
import { click, key, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([
    [t.createMeeting, '#/create'],
    [t.calendarTitle, '#/calendar'],
    ['Tomorrow’s schedule', '#/calendar'],
    [t.findTime, '#/availability'],
    [t.statsTitle, '#/stats'],
    [t.settings, '#/settings'],
])('routes command %s and dismisses the palette', async (label, hash) => {
    // Arrange
    const { snap, api } = await demo();
    await render(h(Popup, { snap }));
    await click(t.hotkeyPalette);

    // Act
    await typeText(element<HTMLInputElement>('.command-palette input'), label);
    await press('.palette-option');
    const selection = await api.getCalendarSelection();

    // Assert
    expect(document.querySelector('dialog')).toBeNull();
    expect(location.hash).toBe(hash);
    if (label === 'Tomorrow’s schedule') expect(selection?.day).toBe('2027-01-12');
});

it('wraps keyboard selection, handles empty search and opens the selected meeting', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Popup, { snap }));
    await click(t.hotkeyPalette);
    const input = element<HTMLInputElement>('.command-palette input');

    // Act
    await key(input, 'ArrowUp');
    const last = element('.palette-option.active').textContent;
    await key(input, 'ArrowDown');
    const first = element('.palette-option.active').textContent;
    await typeText(input, 'xyz123');
    await key(input, 'Enter');
    const empty = element('.palette-results').textContent;
    await typeText(input, 'design review');
    await key(input, 'Enter');
    await tick();

    // Assert
    expect(last).toBe(t.settings);
    expect(first).toBe(t.hotkeyJoin);
    expect(empty).toBe('No results');
    expect(document.body.textContent).toContain('Design review');
    expect(document.querySelector('.preparation-card')).toBeTruthy();
});

it.each([t.privacyOn, t.refresh, t.hotkeyJoin])('executes %s from the palette', async (label) => {
    // Arrange
    const { snap, api } = await demo();
    const open = vi.spyOn(api, 'openUrl').mockResolvedValue(undefined);
    const sync = vi.spyOn(api, 'syncNow');
    const hide = vi.spyOn(api, 'setPrivacyMode');
    await render(h(Popup, { snap }));
    await click(t.hotkeyPalette);

    // Act
    await typeText(element<HTMLInputElement>('.command-palette input'), label);
    await press('.palette-option');

    // Assert
    expect(open).toHaveBeenCalledTimes(Number(label === t.hotkeyJoin));
    expect(sync).toHaveBeenCalledTimes(Number(label === t.refresh));
    expect(hide).toHaveBeenCalledTimes(Number(label === t.privacyOn));
});
