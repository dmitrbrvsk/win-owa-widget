import { type Session, session as electronSession } from 'electron';

import { oneLine } from '../../shared/text';
import { log } from '../log';

import { retryAfter } from './errors';
import {
    type CertState,
    configureSession,
    type HttpRequest,
    type HttpResponse,
    OwaError,
    sendRequest,
} from './http';
import { fetchLoginForm, notOwa } from './login-page';
import {
    extractCanaryFromHtml,
    loginFormBody,
    looksLikeOwaLogon,
    owaLoginForm,
    validCanary,
} from './parse';
import { parseBaseUrl } from './server-url';

export interface OwaClientOptions {
    serverUrl: string;
    /** In-memory session partition; reused between clients so that rebuilding one does not grow memory. */
    partition?: string;
    useWindowsAuth: boolean;
    username?: string;
    password?: string;
    trustedFingerprint?: string;
    onConnectionStage?: (stage: 'server' | 'certificate' | 'auth') => void;
}

const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';

// Reused partitions need ordered cleanup: an old dispose must finish before a new login begins.
const resets = new WeakMap<Session, Promise<void>>();

function resetSession(session: Session, cookiesOnly = false): Promise<void> {
    const next = (resets.get(session) ?? Promise.resolve())
        .catch(() => {})
        .then(async () => {
            if (!cookiesOnly) {
                await session.clearAuthCache();
                await session.closeAllConnections();
            }
            await session.clearStorageData(cookiesOnly ? { storages: ['cookies'] } : undefined);
        });
    resets.set(session, next);
    void next.catch(() => {}); // A caller sees the failure, never an unhandled background rejection.
    return next;
}

export class OwaSession {
    protected canary?: string;
    readonly base: string;
    readonly host: string;
    /** `host[:port]`, the one origin this client talks to. */
    private readonly origin: string;
    private readonly port: number;
    private readonly ses: Session;
    private readonly abort = new AbortController();
    private readonly ready: Promise<void>;
    private readonly cert: CertState = {};
    private authInFlight?: Promise<void>;
    constructor(private readonly opts: OwaClientOptions) {
        this.base = parseBaseUrl(opts.serverUrl);
        const baseUrl = new URL(this.base);
        this.host = baseUrl.hostname;
        this.origin = baseUrl.host;
        this.port = Number(baseUrl.port || 443);
        // In-memory partition (no "persist:" prefix): cookies live only as long as the app runs. The
        // partition is reused, so a new client starts by clearing whatever the previous one left.
        this.ses = electronSession.fromPartition(opts.partition ?? 'owa', { cache: false });
        this.ready = resetSession(this.ses);
        this.ses.setUserAgent(USER_AGENT, 'ru-RU,ru,en-US,en');
        configureSession(
            this.ses,
            this.origin,
            { useWindowsAuth: opts.useWindowsAuth, trustedFingerprint: opts.trustedFingerprint },
            this.cert,
        );
    }

    async send(req: HttpRequest, check?: () => void): Promise<HttpResponse> {
        await this.ready;
        this.assertActive(req.signal);
        check?.();
        const response = await sendRequest(
            this.ses,
            {
                ...req,
                signal: req.signal ?? this.abort.signal,
                onResponse: () => {
                    this.opts.onConnectionStage?.('server');
                    this.opts.onConnectionStage?.('certificate');
                },
            },
            {
                host: this.host,
                port: this.port,
                origin: this.origin,
                username: this.opts.username,
                password: this.opts.password,
            },
            this.cert,
        );
        if (response.status === 429 || response.status === 503)
            throw new OwaError(
                'server',
                `Exchange временно недоступен (HTTP ${response.status})`,
                response.status,
                undefined,
                retryAfter(response.headers['retry-after']),
            );
        return response;
    }

    assertActive(signal?: AbortSignal) {
        this.abort.signal.throwIfAborted();
        signal?.throwIfAborted();
    }

    url(path: string) {
        return `${this.base}${path}`;
    }

    // ---------- Auth ----------

    async authenticate(signal?: AbortSignal): Promise<void> {
        this.assertActive(signal);
        if (!this.authInFlight) {
            this.authInFlight = this.doAuthenticate(signal)
                .then(() => {
                    this.opts.onConnectionStage?.('auth');
                })
                .finally(() => {
                    this.authInFlight = undefined;
                });
        }
        return this.authInFlight;
    }

    private async cookieCanary(signal?: AbortSignal): Promise<string | undefined> {
        this.assertActive(signal);
        const cookies = await this.ses.cookies.get({ name: 'X-OWA-CANARY' });
        this.assertActive(signal);
        return validCanary(
            cookies.find((c) => !c.domain || this.host.endsWith(c.domain.replace(/^\./, '')))
                ?.value ?? cookies[0]?.value,
        );
    }

    private async doAuthenticate(signal?: AbortSignal): Promise<void> {
        this.canary = undefined;
        await this.ready;
        this.assertActive(signal);
        await resetSession(this.ses, true);
        this.assertActive(signal);

        // Path A — Integrated Windows Auth. With SSO the server answers 401 Negotiate/NTLM and
        // Chromium completes the handshake (signed-in user, or the stored login/password via the
        // `login` event). A plain GET /owa/ then returns the page and the CANARY cookie.
        const page = await this.send({
            url: this.url('/owa/'),
            headers: { Accept: 'text/html,*/*;q=0.9' },
            signal,
        });
        this.canary =
            (await this.cookieCanary(signal)) ?? validCanary(extractCanaryFromHtml(page.text()));
        if (this.canary) {
            log.info(`auth: session established via GET /owa/ (HTTP ${page.status})`);
            return;
        }

        const logonPage = looksLikeOwaLogon(page.url, page.text());
        log.info(
            `auth: GET /owa/ → HTTP ${page.status}, no canary, ${logonPage ? 'OWA logon page' : 'not a logon page'}`,
        );

        // Path B — classic OWA forms login.
        if (!this.opts.username || !this.opts.password) {
            if (page.status === 401 || logonPage) {
                throw new OwaError(
                    'auth',
                    this.opts.useWindowsAuth
                        ? 'Вход Windows не подошёл — укажите логин и пароль'
                        : 'Укажите логин и пароль',
                    page.status,
                );
            }
            throw notOwa(this, page);
        }

        // The password goes only to OWA's own logon form (…/auth.owa on this host), never to whatever form a page happens to have.
        const form =
            (logonPage ? owaLoginForm(page.text(), page.url, this.base) : null) ??
            (await fetchLoginForm(this, page, signal));

        const action = new URL(form.action);
        if (
            action.protocol !== 'https:' ||
            action.host.toLowerCase() !== this.origin.toLowerCase()
        ) {
            throw new OwaError(
                'loginHost',
                `Форма входа отправляет пароль не на ${this.origin} по https: ${oneLine(`${action.protocol}//${action.host}`, 120)}`,
            );
        }

        const auth = await this.send({
            method: 'POST',
            url: form.action,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Referer: form.referer,
                Origin: this.base,
                Accept: 'text/html,*/*;q=0.9',
            },
            body: loginFormBody(form, this.opts.username, this.opts.password),
            signal,
        });

        this.canary =
            (await this.cookieCanary(signal)) ?? validCanary(extractCanaryFromHtml(auth.text()));
        if (this.canary) {
            log.info(`auth: form POST → HTTP ${auth.status}, canary found`);
        } else {
            const again = await this.send({
                url: this.url('/owa/'),
                headers: { Accept: 'text/html,*/*;q=0.9' },
                signal,
            });
            this.canary =
                (await this.cookieCanary(signal)) ??
                validCanary(extractCanaryFromHtml(again.text()));
            log.info(
                `auth: form POST → HTTP ${auth.status}; GET /owa/ again → HTTP ${again.status}, canary ${this.canary ? 'found' : 'missing'}`,
            );
        }
        if (this.canary) return;

        rejectLogin(auth);
    }
    protected async ensureCanary(signal?: AbortSignal): Promise<string> {
        if (!this.canary) await this.authenticate(signal);
        const fresh = await this.cookieCanary(signal);
        if (fresh) this.canary = fresh;
        if (!this.canary) throw new OwaError('auth', 'Нет сессии OWA');
        return this.canary;
    }
    get signal() {
        return this.abort.signal;
    }
    get hasSession() {
        return !!this.canary;
    }
    dispose() {
        if (this.abort.signal.aborted) return;
        this.abort.abort(new OwaError('other', 'Запрос отменен: аккаунт изменился'));
        void resetSession(this.ses);
    }
}

function rejectLogin(auth: HttpResponse): never {
    if (looksLikeOwaLogon(auth.url, auth.text()))
        throw new OwaError('auth', 'Exchange не принял логин или пароль', auth.status);
    if (auth.status === 401 || auth.status === 440)
        throw new OwaError('auth', `Сервер отклонил вход (HTTP ${auth.status})`, auth.status);
    throw new OwaError(
        'server',
        `Сервер принял форму входа (HTTP ${auth.status}), но сессия OWA не появилась`,
        auth.status,
    );
}
