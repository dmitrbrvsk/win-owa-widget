// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Availability } from '../src/renderer/Availability';

import { choose, demo, element, press, tick } from './demoScreen';
import { key, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each(['ru', 'en'])('can close and reopen a localized sharing preview in %s', async (lang) => {
    // Arrange
    const { snap, api } = await demo(`lang=${lang}`);
    const copy = vi.spyOn(api, 'copyText');
    await render(h(Availability, { snap }));
    await tick();

    // Act
    await press('.av-head .schedule-line button', 1);
    await choose('dialog select', '5');
    await choose('dialog select', '30', 1);
    await choose('dialog select', 'UTC', 2);
    await press('dialog .primary');
    const saved = element('dialog .primary').textContent;
    await press('dialog .icon-btn');
    await press('.av-head .schedule-line button', 1);
    const reset = element('dialog .primary').textContent;

    // Assert
    expect(saved).toBe(lang === 'ru' ? 'Скопировано' : 'Copied');
    expect(reset).toBe(lang === 'ru' ? 'Скопировать' : 'Copy');
    expect(copy.mock.calls[0][0]).toContain('UTC');
});

it('queues the latest week, removes an optional attendee and falls back to local events', async () => {
    // Arrange
    const { snap, api } = await demo('lang=ru');
    snap.demo = false;
    snap.accounts = [{ id: 'one', label: 'Work', visible: true, color: '#123456', phase: 'ok' }];
    snap.selectedAccountId = 'one';
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof api.getAvailability>>>();
    const original = api.getAvailability.bind(api);
    const load = vi
        .spyOn(api, 'getAvailability')
        .mockImplementation(async (req) => ({ ...(await original(req)), self: undefined }))
        .mockReturnValueOnce(pending.promise);
    await render(h(Availability, { snap }));
    await tick();

    // Act
    await press('.av-nav button', 1);
    await tick();
    pending.resolve(await original(load.mock.calls[0][0]));
    await tick();
    const current = element('.av-week').textContent;
    await press('.av-nav button', 2);
    await tick();
    const optional = element<HTMLInputElement>('.people input', 1);
    await typeText(optional, 'one@example.org');
    await key(optional, 'Enter');
    await tick();
    await press('.chip button');
    await tick();

    // Assert
    expect(element('.av-week').textContent).not.toBe(current);
    expect(load.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(element('.av-note').textContent).toBeTruthy();
    expect(document.querySelector('.chip')).toBeNull();
});
