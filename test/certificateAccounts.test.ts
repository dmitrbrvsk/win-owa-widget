import { expect, it } from 'vitest';

import { ipcHarness } from './ipcSecurityHarness';

const cert = {
    host: 'mail.example.test',
    fingerprint: `sha256/${'A'.repeat(43)}=`,
    issuer: 'Test',
    subject: 'Test',
    validTo: '2030-01-01T00:00:00Z',
    reason: 'Test',
};

async function fixture() {
    const h = ipcHarness(false, true);
    const registry = h.accounts!;
    const [popup] = h.windows;
    const secondHost = `${cert.host}:8443`;
    const first = registry.add({ serverUrl: cert.host, username: '', label: 'A' });
    const second = registry.add({ serverUrl: secondHost, username: '', label: 'B' });
    const primary = registry.calendar(first);
    const other = registry.calendar(second);
    // Both endpoints present the same fingerprint. Only the secondary has a sync error.
    h.certificate(cert);
    await primary.testConnection({ settings: primary.settings });
    h.certificate({ ...cert, host: secondHost });
    await other.syncNow();
    expect(registry.syncState.accountId).toBe(second);
    expect(primary.pendingCertificate()).toEqual(cert);
    h.confirm.mockResolvedValue({ response: 1 });
    await h.call('openSettings');
    const settings = h.windows[1];
    return { ...h, primary, other, first, second, popup, settings, secondHost };
}

it('only lets the popup approve the account whose error it shows', async () => {
    const h = await fixture();
    await expect(h.callFrom(h.popup, 'trustCertificate', cert.fingerprint)).rejects.toThrow(
        /Аккаунт/,
    );
    await expect(
        h.callFrom(h.popup, 'trustCertificate', cert.fingerprint, h.first),
    ).rejects.toThrow(/Аккаунт/);
    expect(h.confirm).not.toHaveBeenCalled();
    await h.callFrom(h.popup, 'trustCertificate', cert.fingerprint, h.second);
    expect(h.other.settings.account.trustedCertHost).toBe(h.secondHost);
    expect(h.primary.settings.account.trustedCertHost).toBeUndefined();
});

it('rejects a popup approval if another sync error takes priority during consent', async () => {
    const h = await fixture();
    h.confirm.mockImplementation(async () => {
        h.certificate(cert);
        await h.primary.syncNow();
        return { response: 1 };
    });
    await expect(
        h.callFrom(h.popup, 'trustCertificate', cert.fingerprint, h.second),
    ).rejects.toThrow(/Аккаунт/);
    expect(h.other.settings.account.trustedCertHost).toBeUndefined();
});

it('rechecks the selected settings account after the native dialog', async () => {
    const h = await fixture();
    h.confirm.mockImplementation(async () => {
        await h.callFrom(h.settings, 'selectAccount', h.second);
        return { response: 1 };
    });
    await expect(
        h.callFrom(h.settings, 'trustCertificate', cert.fingerprint, h.first),
    ).rejects.toThrow(/Аккаунт/);
    expect(h.primary.settings.account.trustedCertHost).toBeUndefined();
});

it('only the settings window can forget the pin of its current account', async () => {
    const h = await fixture();
    await h.callFrom(h.settings, 'trustCertificate', cert.fingerprint, h.first);
    await h.call('openCalendar');
    const calendar = h.windows.at(-1)!;
    await Promise.all(
        [h.popup, calendar, undefined].map((win) =>
            expect(h.callFrom(win, 'forgetCertificate', h.first)).rejects.toThrow(/настройки/),
        ),
    );
    await h.callFrom(h.settings, 'selectAccount', h.second);
    await expect(h.callFrom(h.settings, 'forgetCertificate', h.first)).rejects.toThrow(/Аккаунт/);
    expect(h.primary.settings.account.trustedCertHost).toBe(cert.host);
    await h.callFrom(h.settings, 'selectAccount', h.first);
    await h.callFrom(h.settings, 'forgetCertificate', h.first);
    expect(h.primary.settings.account.trustedCertHost).toBeUndefined();
});
