// HTTP on Chromium's network stack (Electron `net`): cookies, proxy settings, the Windows
// certificate store and Integrated Windows Authentication (Kerberos / NTLM) come for free.
import { net, type Session, session } from 'electron';
import { randomUUID } from 'node:crypto';

import { oneLine } from '../../shared/text';
import { type CertInfo } from '../../shared/types';
import { log, safeUrlForLog } from '../log';

import { certReason, OwaError } from './errors';
import { redirectRefusal, requestRefusal } from './redirect';

export { OwaError } from './errors';

export class OwaResponseLimitError extends OwaError {
    constructor() {
        super('server', 'Сервер прислал слишком большой ответ');
    }
}

/** A calendar answer is a few hundred KB; anything bigger is a broken or hostile server. */
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

export interface HttpResponse {
    status: number;
    url: string;
    headers: Record<string, string | string[]>;
    body: Buffer;
    text(): string;
    redirects: string[];
}

export interface HttpRequest {
    method?: 'GET' | 'POST';
    url: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
    /** Response headers prove server reachability and TLS acceptance, even if the body later fails. */
    onResponse?: () => void;
}

export interface CredentialPolicy {
    /** The only host that may receive an NTLM / Negotiate / Basic answer. */
    host: string;
    port: number;
    /** `host[:port]` of the configured server: the only place a request, a redirect or a login form may lead. */
    origin: string;
    username?: string;
    password?: string;
}

/** Shared state the session's certificate hook writes and requests read. */
export interface CertState {
    active?: number;
    current?: { rejected?: CertInfo };
}

function cancellationError(signal: AbortSignal | undefined): OwaError {
    const reason: unknown = signal?.reason;
    return reason instanceof OwaError
        ? reason
        : new OwaError('other', 'Запрос отменен: аккаунт изменился');
}

export function sendRequest(
    ses: Session,
    req: HttpRequest,
    creds: CredentialPolicy,
    cert: CertState,
): Promise<HttpResponse> {
    return new Promise((resolve, reject) => {
        if (req.signal?.aborted) {
            reject(cancellationError(req.signal));
            return;
        }
        // Every request, not only a redirect, stays on the configured https origin: a login form that
        // names http:// or another port must not get the password.
        const refused = requestRefusal(req.url, creds.origin);
        if (refused) {
            log.warn(`${req.method ?? 'GET'} ${safeUrlForLog(req.url)}: refused (${refused})`);
            reject(new OwaError('loginHost', refused));
            return;
        }
        const redirects: string[] = [];
        let currentUrl = req.url;
        let loginAttempts = 0;
        let authRejected = false;
        let foreignAuthHost: string | undefined;
        let settled = false;

        const method = req.method ?? 'GET';
        const tag = `${method} ${safeUrlForLog(req.url)}`;
        const request = net.request({
            method,
            url: req.url,
            session: ses,
            useSessionCookies: true,
            redirect: 'manual',
        });

        for (const [k, v] of Object.entries(req.headers ?? {})) request.setHeader(k, v);

        // A verifier callback belongs to the session. Only use it directly if the
        // request ran alone and the verifier actually observed a new rejection.
        cert.current = cert.active ? undefined : {};
        cert.active = (cert.active ?? 0) + 1;
        const cleanup = () => {
            cert.current = undefined;
            cert.active = (cert.active ?? 1) - 1;
            // eslint-disable-next-line @typescript-eslint/no-use-before-define -- Cleanup runs only from callbacks after timer and abort handler initialization; the closures deliberately share one teardown path.
            clearTimeout(timer);
            // eslint-disable-next-line @typescript-eslint/no-use-before-define -- Cleanup runs only from callbacks after timer and abort handler initialization; the closures deliberately share one teardown path.
            req.signal?.removeEventListener('abort', onAbort);
        };
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            request.abort();
            reject(new OwaError('network', 'Сервер не ответил вовремя'));
        }, req.timeoutMs ?? 30_000);

        const fail = (e: OwaError) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(e);
        };

        const onAbort = () => {
            fail(cancellationError(req.signal));
            request.abort();
        };
        req.signal?.addEventListener('abort', onAbort, { once: true });

        request.on('redirect', (status, _method, redirectUrl) => {
            req.onResponse?.();
            // A 307/308 would re-send the POST body (it carries the password on forms login), and custom
            // headers such as the CANARY follow the request: never leave the configured host or HTTPS.
            const refusal = redirectRefusal(redirectUrl, creds.origin);
            if (refusal) {
                log.warn(`${tag}: redirect refused → ${safeUrlForLog(redirectUrl)}`);
                fail(new OwaError('loginHost', refusal));
                request.abort();
                return;
            }
            log.info(`${tag}: ${status} → ${safeUrlForLog(redirectUrl)}`);
            redirects.push(redirectUrl);
            currentUrl = redirectUrl;
            request.followRedirect();
        });

        request.on('login', (authInfo, callback) => {
            if (authInfo.isProxy) {
                callback();
                return;
            }
            loginAttempts += 1;
            const hostOk =
                authInfo.host.toLowerCase() === creds.host.toLowerCase() &&
                authInfo.port === creds.port;
            log.info(
                `${tag}: ${authInfo.scheme} challenge from ${oneLine(authInfo.host, 100)}:${authInfo.port}${hostOk ? '' : ' (foreign host, no credentials)'}${creds.username ? '' : ' (no stored login)'}`,
            );
            if (!hostOk) {
                // Never hand the domain password to a host other than the configured server.
                foreignAuthHost = oneLine(`${authInfo.host}:${authInfo.port}`, 120);
                callback();
                return;
            }
            if (!creds.username || !creds.password || loginAttempts > 1) {
                authRejected = loginAttempts > 1 || !!creds.username;
                callback();
                return;
            }
            callback(creds.username, creds.password);
        });

        request.on('response', (res) => {
            req.onResponse?.();
            const chunks: Buffer[] = [];
            let size = 0;
            res.on('data', (c: Buffer) => {
                size += c.length;
                if (size > MAX_RESPONSE_BYTES) {
                    log.warn(`${tag}: response over ${MAX_RESPONSE_BYTES} bytes, aborted`);
                    fail(new OwaResponseLimitError());
                    request.abort();
                    return;
                }
                chunks.push(c);
            });
            res.on('end', () => {
                if (settled) return;
                settled = true;
                cleanup();
                log.info(
                    `${tag}: HTTP ${res.statusCode}${redirects.length ? ` after ${redirects.length} redirect(s)` : ''}, ${size} bytes`,
                );
                if (res.statusCode === 401 && foreignAuthHost) {
                    reject(
                        new OwaError(
                            'loginHost',
                            `Сервер просит пароль для чужого хоста ${foreignAuthHost}`,
                        ),
                    );
                    return;
                }
                if (res.statusCode === 401 && authRejected) {
                    reject(new OwaError('auth', 'Exchange не принял логин или пароль', 401));
                    return;
                }
                const body = Buffer.concat(chunks);
                // The same answer is read as text several times (the login path alone reads it three times):
                // decoded once, so a big body does not cost one more copy in the main process per call.
                let text: string | undefined;
                resolve({
                    status: res.statusCode,
                    url: currentUrl,
                    headers: res.headers,
                    body,
                    text: () => {
                        text ??= body.toString('utf8');
                        return text;
                    },
                    redirects,
                });
            });
            res.on('error', () => fail(new OwaError('network', 'Соединение прервано')));
        });

        request.on('error', (err) => {
            const msg = err?.message ?? err;
            log.warn(`${tag}: ${msg}`);
            if (/ERR_CERT_|ERR_SSL_|ERR_BAD_SSL/i.test(msg)) {
                if (settled) return;
                if (cert.current?.rejected) {
                    fail(certificateError(cert.current.rejected));
                } else if (/ERR_CERT_/i.test(msg)) {
                    // A cached denial has no fingerprint. Never replay the original request.
                    void inspectCertificate(creds.origin, req.signal).then(
                        (current) => fail(certificateError(current)),
                        () => fail(certificateError()),
                    );
                } else {
                    fail(certificateError());
                }
                return;
            }
            if (
                /ERR_INVALID_AUTH_CREDENTIALS|ERR_UNEXPECTED_SECURITY_LIBRARY_STATUS|ERR_MISCONFIGURED_AUTH_ENVIRONMENT/i.test(
                    msg,
                )
            ) {
                fail(new OwaError('auth', 'Exchange не принял учётные данные'));
                return;
            }
            if (/ERR_TOO_MANY_RETRIES|ERR_INVALID_RESPONSE/i.test(msg) && authRejected) {
                fail(new OwaError('auth', 'Exchange не принял логин или пароль'));
                return;
            }
            fail(new OwaError('network', networkMessage(msg), undefined, msg));
        });

        if (req.body !== undefined) request.write(req.body);
        request.end();
    });
}

function networkMessage(chromiumError: string): string {
    if (/ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED/.test(chromiumError))
        return 'Сервер не найден — проверьте адрес или VPN';
    if (/ERR_INTERNET_DISCONNECTED/.test(chromiumError)) return 'Нет подключения к интернету';
    if (
        /ERR_CONNECTION_(REFUSED|TIMED_OUT|RESET|CLOSED|ABORTED)|ERR_ADDRESS_UNREACHABLE|ERR_TIMED_OUT|ERR_SOCKET_NOT_CONNECTED/.test(
            chromiumError,
        )
    )
        return 'Сервер недоступен — возможно, выключен VPN';
    if (/ERR_PROXY|ERR_TUNNEL_CONNECTION_FAILED|ERR_UNEXPECTED_PROXY_AUTH/.test(chromiumError))
        return 'Ошибка прокси-сервера';
    if (/ERR_(HTTP2|SPDY|QUIC)_/.test(chromiumError))
        return 'Сервер оборвал соединение (ошибка протокола) — возможно, запрос не пропускает шлюз или прокси';
    if (
        /ERR_EMPTY_RESPONSE|ERR_RESPONSE_HEADERS_TRUNCATED|ERR_INCOMPLETE_CHUNKED_ENCODING|ERR_CONTENT_LENGTH_MISMATCH/.test(
            chromiumError,
        )
    )
        return 'Сервер закрыл соединение, не ответив — возможно, запрос заблокирован';
    if (/ERR_BLOCKED_BY_(CLIENT|ADMINISTRATOR|RESPONSE)|ERR_ACCESS_DENIED/.test(chromiumError))
        return 'Запрос заблокирован на этом компьютере или в сети';
    // An unknown reason: the Chromium code itself is the only useful thing to show, and it is not
    // text from the server — it is a fixed identifier, so it can be put in front of the person.
    const code = /\bERR_[A-Z0-9_]{3,60}\b/.exec(chromiumError)?.[0];
    return code ? `Нет связи с сервером Exchange (${code})` : 'Нет связи с сервером Exchange';
}

function certificateError(cert?: CertInfo) {
    const message = cert
        ? `Сертификат сервера ${cert.host} ${cert.reason}. Выдан «${cert.issuer}» для «${cert.subject}»`
        : 'Защищённое соединение с сервером не удалось установить';
    const error = new OwaError('certificate', message, undefined, cert?.fingerprint);
    error.cert = cert;
    return error;
}

function describeCertificate(request: Electron.Request, host: string): CertInfo {
    const c = request.certificate;
    return {
        host,
        fingerprint: c.fingerprint,
        issuer: oneLine(c.issuerName || c.issuer?.commonName || '?', 200),
        subject: oneLine(c.subjectName || c.subject?.commonName || '?', 200),
        validTo: new Date(c.validExpiry * 1000).toISOString(),
        reason: certReason(request.verificationResult, request.errorCode),
    };
}

/** A fresh Chromium verdict, without a pin, cookies, Windows login or an OWA request. */
export async function inspectCertificate(origin: string, signal?: AbortSignal) {
    const server = new URL(`https://${origin}`);
    if (server.host !== origin) return;
    const probe = session.fromPartition(`owa-certificate-${randomUUID()}`, { cache: false });
    probe.allowNTLMCredentialsForDomains('');
    let rejected: CertInfo | undefined;
    probe.setCertificateVerifyProc((request, callback) => {
        if (request.hostname.toLowerCase() === server.hostname && request.errorCode !== 0)
            rejected = describeCertificate(request, server.host);
        callback(-2); // Stop at TLS, even if the server now has a valid certificate.
    });
    const timeout = AbortSignal.timeout(10_000);
    try {
        await probe.fetch(server.href, {
            method: 'HEAD',
            credentials: 'omit',
            redirect: 'error',
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
    } catch {
        // Only a rejection observed by this verifier may be presented for approval.
        return rejected;
    } finally {
        probe.setCertificateVerifyProc(null);
    }
}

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
            const rejected = describeCertificate(request, expected);
            if (cert.current) cert.current.rejected = rejected;
            log.warn(
                `certificate for ${expected} rejected: ${request.verificationResult} (${request.errorCode}); issuer "${rejected.issuer}", fingerprint ${fp}`,
            );
        }
        callback(-3);
    });
}
