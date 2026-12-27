// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/popup';

import { demo, element, press } from './demoScreen';
import { click, key, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each(['network', 'auth', 'certificate', 'notConfigured', 'syncing'] as const)(
    'shows the corresponding sync action for %s',
    async (phase) => {
        // Arrange
        const { api, snap } = await demo('error=network&lang=en');
        const cert = {
            host: 'test.example.org',
            issuer: 'issuer',
            subject: 'subject',
            reason: 'expired',
            validTo: '2028',
            fingerprint: 'fixture',
        };
        snap.syncAccountId = 'work';
        snap.sync =
            phase === 'syncing' || phase === 'notConfigured'
                ? { phase }
                : { phase: 'error', errorKind: phase, error: 'offline', untrustedCert: cert };
        const trust = vi.spyOn(api, 'trustCertificate').mockRejectedValue(new Error('expired'));
        const sync = vi.spyOn(api, 'syncNow');
        await render(h(Popup, { snap }));

        // Act
        if (phase !== 'syncing') await press('.foot .btn');
        const message = document.body.textContent;

        // Assert
        expect(trust).toHaveBeenCalledTimes(Number(phase === 'certificate'));
        expect(sync).toHaveBeenCalledTimes(Number(phase === 'network'));
        if (phase === 'certificate') {
            expect(trust).toHaveBeenCalledWith(cert.fingerprint, 'work');
            expect(message).toContain('expired');
        }
        if (phase === 'auth' || phase === 'notConfigured') expect(location.hash).toBe('#/settings');
        if (phase === 'syncing') expect(element('.foot .spin')).toBeTruthy();
    },
);

it.each(['', 'error=network&'])(
    'keeps the expand button next to the privacy lock (%s)',
    async (query) => {
        // Arrange
        const { snap } = await demo(`${query}lang=en`);

        // Act
        await render(h(Popup, { snap }));

        // Assert
        expect(element('.foot button', 1).getAttribute('aria-label')).toBe(t.calendarExpand);
    },
);

it('routes native popup, palette and open-event notifications', async () => {
    // Arrange
    const { snap, api } = await demo();
    const open = vi.spyOn(api, 'onOpenEvent');
    const shown = vi.spyOn(api, 'onPopupShown');
    const palette = vi.spyOn(api, 'onPaletteRequested');
    await render(h(Popup, { snap }));
    const event = snap.events.find((e) => e.title.startsWith('Design review'))!;

    // Act
    await act(async () => open.mock.calls[0][0]('missing'));
    const missing = document.querySelector('.preparation-card');
    await act(async () => open.mock.calls[0][0](event.id));
    const card = document.querySelector('.preparation-card');
    await act(async () => shown.mock.calls[0][0]());
    const reset = document.querySelector('.preparation-card');
    await act(async () => palette.mock.calls[0][0]());

    // Assert
    expect(missing).toBeNull();
    expect(card).toBeTruthy();
    expect(reset).toBeNull();
    expect(element('.command-palette')).toBeTruthy();
});

it('opens and closes invitations, meeting details and calendar from the popup', async () => {
    // Arrange
    const { snap, api } = await demo();
    const open = vi.spyOn(api, 'openCalendar');
    await render(h(Popup, { snap }));

    // Act
    await press('.invites-head');
    const count = document.querySelectorAll('.invite-item').length;
    await press('.invite-item');
    const card = document.body.textContent;
    await key(window, 'Escape');
    await press('.banner .name');
    await key(window, 'Escape');
    await click(t.nextDay);
    await click(t.calendarExpand);
    await press('.title');

    // Assert
    expect(count).toBeGreaterThan(0);
    expect(card).toContain('Meeting preparation');
    expect(open).toHaveBeenCalledWith({ day: '2027-01-12' });
    expect(element('.banner').textContent).toContain('Team stand-up');
});

it('supports physical search and palette shortcuts even on another keyboard layout', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Popup, { snap }));
    const shortcut = async (code: string) => {
        await act(async () => {
            window.dispatchEvent(
                new KeyboardEvent('keydown', { code, ctrlKey: true, bubbles: true }),
            );
        });
    };

    // Act
    await shortcut('KeyF');
    const input = element<HTMLInputElement>('.search-input');
    await typeText(input, 'Team');
    await shortcut('KeyF');
    const selected = input.selectionEnd;
    await key(window, 'Escape');
    await shortcut('KeyK');
    await shortcut('KeyF');

    // Assert
    expect(selected).toBe(4);
    expect(document.querySelector('.search-input')).toBeNull();
    expect(document.querySelector('.command-palette')).toBeTruthy();
});
