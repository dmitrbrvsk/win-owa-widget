// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Settings } from '../src/renderer/Settings';

import { demo, element, tick } from './demoScreen';
import { click, render, t } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([true, false])(
    'previews the same report that is copied and handles clipboard failure (%s)',
    async (fail) => {
        // Arrange
        const { api, snap } = await demo();
        snap.selectedAccountId = 'work';
        const copy = vi.spyOn(api, 'copyText');
        if (fail) copy.mockRejectedValue(new Error('clipboard unavailable'));
        await render(h(Settings, { snap }));

        // Act
        await click(t.supportCopy);
        const preview = element('.support-preview pre').textContent;

        // Assert
        expect(copy).toHaveBeenCalledWith(preview);
        expect(preview).not.toContain(snap.settings.account.serverUrl);
        expect(document.body.textContent).toContain(
            fail ? 'clipboard unavailable' : t.supportCopied,
        );
    },
);

it.each([true, false])(
    'binds certificate confirmation to the selected account (%s)',
    async (fail) => {
        // Arrange
        const { api, snap } = await demo();
        snap.selectedAccountId = 'work';
        const cert = {
            host: 'test.example.org',
            issuer: 'issuer',
            subject: 'subject',
            reason: 'expired',
            validTo: '2028-01-11',
            fingerprint: 'fixture',
        };
        vi.spyOn(api, 'testConnection').mockResolvedValue({
            ok: false,
            message: 'untrusted',
            untrustedCert: cert,
        });
        const trust = vi.spyOn(api, 'trustCertificate');
        if (fail) trust.mockRejectedValue(new Error('stale certificate'));
        await render(h(Settings, { snap }));

        // Act
        await click(t.testConnection);
        const first = document.body.textContent;
        await click(t.trustCert);

        // Assert
        expect(first).toContain(cert.fingerprint);
        expect(trust).toHaveBeenCalledWith('fixture', 'work');
        expect(document.body.textContent.includes(cert.fingerprint)).toBe(fail);
        if (fail) expect(document.body.textContent).toContain('stale certificate');
    },
);

it('avoids displaying a late support report after the screen closes', async () => {
    // Arrange
    const { api, snap } = await demo();
    snap.selectedAccountId = 'work';
    const report = await api.getSupportReport();
    const pending = Promise.withResolvers<typeof report>();
    vi.spyOn(api, 'getSupportReport').mockReturnValue(pending.promise);
    const copy = vi.spyOn(api, 'copyText');
    await render(h(Settings, { snap }));

    // Act
    await click(t.supportCopy);
    await render(null);
    pending.resolve(report);
    await tick();

    // Assert
    expect(copy).not.toHaveBeenCalled();
    expect(document.querySelector('.support-preview')).toBeNull();
});
