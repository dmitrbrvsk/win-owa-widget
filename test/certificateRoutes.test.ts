import { expect, it, vi } from 'vitest';

import { registerCertificateIpc } from '../src/main/certificate-ipc';
import { IPC } from '../src/shared/types';

const { sender, inspect } = vi.hoisted(() => ({ sender: vi.fn(), inspect: vi.fn() }));
vi.mock('electron', () => ({ BrowserWindow: { fromWebContents: sender } }));
vi.mock('../src/main/owa/certificate-probe', () => ({ inspectCertificate: inspect }));
const fingerprint = `sha256/${'A'.repeat(43)}=`;
const cert = {
    fingerprint,
    host: 'mail.example.org',
    issuer: 'Example',
    subject: 'Example',
    validTo: '2028-01-01',
    reason: 'expired',
};
function setup(origin = 'popup', multiple = true) {
    const popup = { isDestroyed: vi.fn(() => false) };
    const settings = { isDestroyed: vi.fn(() => false) };
    sender.mockReturnValue(
        new Map([
            ['popup', popup],
            ['settings', settings],
        ]).get(origin),
    );
    const syncState = {
        accountId: 'work',
        sync: { phase: 'error', errorKind: 'certificate', untrustedCert: cert },
    };
    const calendar = {
        pendingCertificate: () => cert,
        accountRevision: 2,
        trustCertificate: vi.fn(),
        forgetCertificate: vi.fn(),
    };
    inspect.mockResolvedValue(cert);
    const askNative = vi.fn(async () => 1);
    const check = vi.fn();
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const context = {
        handle: handlers.set.bind(handlers),
        accounts: multiple ? { syncState, calendar: () => calendar } : undefined,
        calendarContext: () => ({ calendar, check }),
        popup: () => popup,
        settings: () => settings,
        askNative,
    };
    registerCertificateIpc(context as unknown as Parameters<typeof registerCertificateIpc>[0]);
    const invoke = async (channel: string, ...args: unknown[]) =>
        handlers.get(channel)!({ sender: {} }, ...args);
    return { popup, settings, askNative, check, calendar, syncState, invoke };
}
it.each(['popup', 'settings'])('confirms the pending certificate from %s', async (origin) => {
    // Arrange
    const { calendar, check, invoke, askNative } = setup(origin);

    // Act
    await invoke(IPC.trustCertificate, fingerprint, 'work');

    // Assert
    expect(askNative).toHaveBeenCalledOnce();
    expect(check).toHaveBeenCalledTimes(origin === 'settings' ? 1 : 0);
    expect(calendar.trustCertificate).toHaveBeenCalledExactlyOnceWith({
        fingerprint,
        host: cert.host,
        accountRevision: 2,
    });
});

it.each([
    'unknown',
    'wrong account',
    'missing account',
    'wrong phase',
    'wrong error',
    'fingerprint',
    'invalid',
    'settings',
] as const)('rejects invalid trust context before prompting (%s)', async (mode) => {
    // Arrange
    const { calendar, invoke, syncState, askNative } = setup(
        mode === 'unknown' || mode === 'settings' ? mode : 'popup',
    );
    if (mode === 'wrong phase') syncState.sync.phase = 'ok';
    if (mode === 'wrong error') syncState.sync.errorKind = 'network';
    if (mode === 'missing account') syncState.accountId = '';
    const different = mode === 'fingerprint' ? fingerprint.replaceAll('A', 'B') : fingerprint;
    const fp = mode === 'invalid' ? 'bad' : different;
    const source = mode === 'wrong account' ? 'other' : 'work';
    const id = mode === 'settings' ? undefined : source;

    // Act
    const error = await invoke(IPC.trustCertificate, fp, id).catch((e: unknown) => e);

    // Assert
    expect(error).toBeInstanceOf(Error);
    expect(calendar.trustCertificate).not.toHaveBeenCalled();
    expect(askNative).not.toHaveBeenCalled();
});

it.each(['cancel', 'closed', 'changed'] as const)(
    'rechecks window and account after consent (%s)',
    async (mode) => {
        // Arrange
        const { calendar, invoke, syncState, popup, askNative } = setup();
        askNative.mockImplementation(async () => {
            if (mode === 'changed') syncState.accountId = 'other';
            if (mode === 'closed') popup.isDestroyed.mockReturnValue(true);
            return mode === 'cancel' ? 0 : 1;
        });

        // Act
        const result = await invoke(IPC.trustCertificate, fingerprint, 'work').catch(
            (e: unknown) => e,
        );

        // Assert
        if (mode === 'cancel') expect(result).toBeUndefined();
        else expect(result).toBeInstanceOf(Error);
        expect(calendar.trustCertificate).not.toHaveBeenCalled();
    },
);

it.each(['settings', 'popup'])('only permits settings to remove a pin (%s)', async (origin) => {
    // Arrange
    const { calendar, invoke } = setup(origin, false);

    // Act
    const result = await invoke(IPC.forgetCertificate).catch((e: unknown) => e);

    // Assert
    expect(calendar.forgetCertificate).toHaveBeenCalledTimes(origin === 'settings' ? 1 : 0);
    if (origin === 'popup') expect(result).toBeInstanceOf(Error);
});
