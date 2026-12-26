import { session, WebContentsView } from 'electron';

import { serverKey } from '../../shared/server-url';
import { oneLine } from '../../shared/text';
import { type CertInfo } from '../../shared/types';

import { certReason } from './errors';

export function describeCertificate(
    c: Electron.Certificate,
    host: string,
    reason: string,
): CertInfo {
    return {
        host,
        fingerprint: c.fingerprint,
        issuer: oneLine(c.issuerName || c.issuer?.commonName || '?', 200),
        subject: oneLine(c.subjectName || c.subject?.commonName || '?', 200),
        validTo: new Date(c.validExpiry * 1000).toISOString(),
        reason,
    };
}

let probe: Electron.Session | undefined;

function probeSession() {
    if (probe) return probe;
    const isolated = session.fromPartition('owa-certificate', { cache: false });
    isolated.allowNTLMCredentialsForDomains('');
    // Stop at TLS even when the certificate has become valid. Preserve Chromium's
    // own errors for invalid certificates so the navigation reports the peer.
    isolated.setCertificateVerifyProc((request, callback) => {
        callback(request.errorCode === 0 ? -2 : -3);
    });
    probe = isolated;
    return isolated;
}

function createProbe() {
    const view = new WebContentsView({
        webPreferences: {
            session: probeSession(),
            sandbox: true,
            javascript: false,
            nodeIntegration: false,
            contextIsolation: true,
        },
    });
    const contents = view.webContents;
    const destroyed = new Promise<void>((resolve) => {
        contents.once('destroyed', () => resolve());
    });
    const close = () => {
        if (!contents.isDestroyed()) contents.close();
    };
    return { view, destroyed, close };
}

type Probe = ReturnType<typeof createProbe>;
let idle: { probe: Probe; timer: NodeJS.Timeout } | undefined;

// Repeatedly creating native views grows Chromium's memory even after destruction.
// Lend the idle view exclusively. Concurrent checks still have separate navigations.
function takeProbe() {
    if (idle) {
        const { probe: available, timer } = idle;
        idle = undefined;
        clearTimeout(timer);
        if (!available.view.webContents.isDestroyed()) return available;
    }
    return createProbe();
}

function parkProbe(available: Probe) {
    const timer = setTimeout(() => {
        idle = undefined;
        available.close();
    }, 1000);
    idle = { probe: available, timer };
}

async function observe(origin: string, signal: AbortSignal) {
    const url = `https://${origin}/`;
    const current = takeProbe();
    const contents = current.view.webContents;
    let rejected: CertInfo | undefined;
    contents.once('certificate-error', (...args) => {
        const [event, target, error, certificate, callback, main] = args;
        event.preventDefault();
        contents.stop();
        callback(false);
        if (main && target === url && error.startsWith('net::ERR_CERT_'))
            rejected = describeCertificate(certificate, origin, certReason(error, 0));
    });
    signal.addEventListener('abort', current.close, { once: true });
    try {
        await contents.loadURL(url);
    } catch (error) {
        if (signal.aborted) return;
        if (rejected) return rejected;
        // Chromium can fail a navigation before reporting the peer certificate.
        if (
            error instanceof Error &&
            'code' in error &&
            (error.code === 'ERR_FAILED' || error.code === 'ERR_CONNECTION_TIMED_OUT')
        )
            return error.code;
    } finally {
        signal.removeEventListener('abort', current.close);
        if (rejected && !signal.aborted && !idle && !contents.isDestroyed()) {
            parkProbe(current);
        } else {
            current.close();
            await current.destroyed;
        }
    }
}

export async function inspectCertificate(origin: string, signal?: AbortSignal) {
    if (!origin || serverKey(origin) !== origin || signal?.aborted) return;
    const timeout = AbortSignal.timeout(10_000);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    // Retry only the isolated TLS probe. A generic failure can also be the deliberate
    // denial of a valid certificate, so allow a third attempt only for a timeout.
    for (let attempt = 1; attempt <= 3 && !deadline.aborted; attempt++) {
        // eslint-disable-next-line no-await-in-loop -- Each navigation must settle before retrying.
        const result = await observe(origin, deadline);
        if (deadline.aborted) return;
        if (typeof result !== 'string') return result;
        if (result === 'ERR_FAILED' && attempt >= 2) return;
    }
}
