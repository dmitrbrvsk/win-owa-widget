// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/popup';

import { demo, element, press, tick } from './demoScreen';
import { click, render, t } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

async function popup() {
    const data = await demo();
    await render(h(Popup, { snap: data.snap }));
    return data;
}

it('keeps an error on screen until it is closed', async () => {
    // Arrange
    const { api } = await popup();
    vi.spyOn(api, 'openCalendar').mockRejectedValue(new Error('Server refused'));

    // Act
    await press(`.foot button[title="${t.calendarExpand}"]`);
    await tick(60_000);
    const after = element('.toast').textContent;
    await press('.toast button');

    // Assert
    expect(after).toContain('Server refused');
    expect(document.querySelector('.toast')).toBeNull();
});

it('lets a confirmation go by itself', async () => {
    // Arrange
    await popup();
    await press('.banner .name');

    // Act
    await click(t.copyAll);
    const shown = element('.toast').textContent;
    await tick(3000);

    // Assert
    expect(shown).toContain(t.copied);
    expect(document.querySelector('.toast')).toBeNull();
});
