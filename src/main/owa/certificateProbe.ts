import { session, WebContentsView } from 'electron';

import { serverKey } from '../../shared/serverUrl';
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

/**
 * Chromium caches verifier decisions, but each failed navigation still reports its
 * own peer certificate. Use one isolated partition and a disposable, unattached
 * view per request, so parallel accounts never share a callback or a pending cert.
 */
export async function inspectCertificate(origin: string, signal?: AbortSignal) {
    if (!origin || serverKey(origin) !== origin || signal?.aborted) return;
    const url = `https://${origin}/`;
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
    let rejected: CertInfo | undefined;
    contents.on('certificate-error', (...args) => {
        const [event, target, error, certificate, callback, main] = args;
        event.preventDefault();
        contents.stop();
        callback(false);
        if (main && target === url && error.startsWith('net::ERR_CERT_'))
            rejected = describeCertificate(certificate, origin, certReason(error, 0));
    });
    const close = () => {
        if (!contents.isDestroyed()) contents.close();
    };
    const timer = setTimeout(close, 10_000);
    signal?.addEventListener('abort', close, { once: true });
    try {
        await contents.loadURL(url);
    } catch {
        if (!signal?.aborted) return rejected;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', close);
        close();
        await destroyed;
    }
}
