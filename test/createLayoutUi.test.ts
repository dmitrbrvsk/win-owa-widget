// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Create } from '../src/renderer/create';

import { demo, element } from './demoScreen';
import { render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({
    api: {
        getFrequent: async () => ({ people: [], places: [] }),
        setCreateGeneration: async () => {},
    },
    isBrowserDemo: true,
    preloadError: null,
}));

it('keeps the all-day switch with the time and the rare options folded after the text', async () => {
    // Arrange
    const { snap } = await demo();

    // Act
    await render(h(Create, { snap }));
    const more = element<HTMLDetailsElement>('.create-more');

    // Assert
    expect(element('.when input[type=checkbox]')).toBeTruthy();
    expect(more.open).toBe(false);
    expect(more.querySelector('select[aria-label="Availability status"]')).not.toBeNull();
    const order = Array.from(
        document.querySelectorAll('#cm-location, .create-more'),
        (node) => node.id || node.className,
    );
    expect(order).toEqual(['cm-location', 'create-more']);
});
