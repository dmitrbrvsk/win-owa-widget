// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/popup';

import { demo } from './demoScreen';
import { render, t } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it('says nothing about free windows when the person has turned them off', async () => {
    // Arrange
    const { snap } = await demo('lang=en&free=off');

    // Act
    await render(h(Popup, { snap }));

    // Assert
    expect(document.body.textContent).not.toContain(t.freeNoneLeft);
    expect(document.querySelector('.dayfree')).toBeNull();
});
