// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/calendar';
import { Settings } from '../src/renderer/settings';

import { demo, press, tick } from './demoScreen';
import { render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const named = (field: Control) =>
    !!field.labels?.length ||
    field.hasAttribute('aria-label') ||
    field.hasAttribute('aria-labelledby');

it('gives every settings field a name a screen reader can say', async () => {
    // Arrange
    const { snap } = await demo();

    // Act
    await render(h(Settings, { snap }));
    const nameless = [...document.querySelectorAll<Control>('input, select, textarea')]
        .filter((field) => !named(field))
        .map((field) => field.closest<HTMLElement>('[data-setting]')?.dataset.setting);

    // Assert
    expect(nameless).toEqual([]);
});

it('tells who accepted without relying on colour', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Calendar, { snap }));

    // Act
    await press('.timeline-meeting-main', 1);
    await tick();
    const marks = [...document.querySelectorAll('.attendee .response')];

    // Assert
    expect(marks.length).toBe(document.querySelectorAll('.attendee').length);
    expect(marks.length).toBeGreaterThan(0);
    for (const mark of marks) {
        expect(mark.getAttribute('aria-label')).toBeTruthy();
        expect(mark.querySelector('svg')).toBeTruthy();
    }
});
