import { type Session } from 'electron';

import { log } from '../log';

import { describeCertificate } from './certificate-probe';
import { certReason } from './errors';
import { type CertState } from './http';

/** Configures a session for one Exchange origin: SSO allow-list and certificate pinning. */
export function configureSession(
    ses: Session,
    origin: string,
    opts: { useWindowsAuth: boolean; trustedFingerprint?: string },
    cert: CertState,
) {
    // The certificate verifier sees only the hostname, so the port comes from the configured origin.
    // Every request is checked against the full origin before it is sent, and the pin itself is
    // stored bound to `host[:port]`.
    const server = new URL(`https://${origin}`);
    const host = server.hostname.toLowerCase();
    const expected = server.host.toLowerCase();
    // Ambient Windows credentials (Kerberos / NTLM) only for the configured server.
    ses.allowNTLMCredentialsForDomains(opts.useWindowsAuth ? host : '');
    ses.setCertificateVerifyProc((request, callback) => {
        if (request.errorCode === 0) {
            callback(-3); // Chromium's own (Windows store) verdict: OK
            return;
        }
        const fp = request.certificate.fingerprint;
        if (
            opts.trustedFingerprint &&
            request.hostname.toLowerCase() === host &&
            fp === opts.trustedFingerprint
        ) {
            callback(0);
            return;
        }
        if (request.hostname.toLowerCase() === host) {
            const rejected = describeCertificate(
                request.certificate,
                expected,
                certReason(request.verificationResult, request.errorCode),
            );
            if (cert.current) cert.current.rejected = rejected;
            log.warn(
                `certificate for ${expected} rejected: ${request.verificationResult} (${request.errorCode}); issuer "${rejected.issuer}", fingerprint ${fp}`,
            );
        }
        callback(-3);
    });
}
