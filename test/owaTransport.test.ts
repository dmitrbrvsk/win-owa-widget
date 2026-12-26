/* eslint-disable unicorn/prefer-event-target -- Electron request and response streams implement Node EventEmitter. */
import { type Session } from 'electron';
import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';

import type * as Probe from '../src/main/owa/certificate-probe';
import { inspectCertificate } from '../src/main/owa/certificate-probe';
import {
    type CertState,
    configureSession,
    type HttpRequest,
    OwaError,
    OwaResponseLimitError,
    sendRequest,
} from '../src/main/owa/http';

const request = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ net: { request } }));
vi.mock('../src/main/log', () => ({
    log: { warn: vi.fn(), info: vi.fn() },
    safeUrlForLog: () => '',
}));
vi.mock('../src/main/owa/certificate-probe', async (importOriginal) => ({
    ...(await importOriginal<typeof Probe>()),
    inspectCertificate: vi.fn(),
}));
const host = 'mail.example.org';
const url = `https://${host}/owa/`;
const policy = { host, origin: host, port: 443 };
const session = {} as Session;
const certificate = {
    host,
    fingerprint: 'test',
    issuer: 'issuer',
    subject: host,
    validTo: '2028-01-01',
    reason: 'expired',
};
function transport() {
    const wire = Object.assign(new EventEmitter(), {
        setHeader: vi.fn(),
        write: vi.fn(),
        end: vi.fn(),
        abort: vi.fn(),
        followRedirect: vi.fn(),
    });
    request.mockReturnValue(wire);
    const response = (statusCode = 200) => {
        const res = Object.assign(new EventEmitter(), { statusCode, headers: {} });
        wire.emit('response', res);
        return res;
    };
    const state: CertState = {};
    const send = (
        patch: Partial<HttpRequest> = {},
        credentials: typeof policy & { username?: string; password?: string } = policy,
    ) => sendRequest(session, { url, ...patch }, credentials, state);
    return { wire, response, state, send };
}
afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
});
it('assembles split UTF-8 data and tracks same-origin redirects', async () => {
    // Arrange
    const { wire, response, state, send } = transport();
    const onResponse = vi.fn();
    const target = `${url}calendar`;
    const data = Buffer.from('Привет');

    // Act
    const result = send({
        method: 'POST',
        headers: { Accept: 'text/plain' },
        body: 'test',
        onResponse,
    });
    wire.emit('redirect', 302, 'GET', target);
    const res = response();
    res.emit('data', data.subarray(0, 1));
    res.emit('data', data.subarray(1));
    res.emit('end');
    const value = await result;

    // Assert
    expect(wire.setHeader).toHaveBeenCalledWith('Accept', 'text/plain');
    expect(wire.write).toHaveBeenCalledWith('test');
    expect(wire.followRedirect).toHaveBeenCalledOnce();
    expect(value.redirects).toEqual([target]);
    expect(value.url).toBe(target);
    expect(value.text()).toBe('Привет');
    expect(onResponse).toHaveBeenCalledTimes(2);
    expect(state.active).toBe(0);
});

it.each(['http://mail.example.org', 'https://other.example.org', 'https://mail.example.org:8443'])(
    'blocks requests and redirects outside the configured origin %s',
    async (destination) => {
        // Arrange
        const { wire, send } = transport();

        // Act
        const direct = send({ url: destination }).catch((e: unknown) => e);
        const redirected = send().catch((e: unknown) => e);
        wire.emit('redirect', 307, 'POST', destination);
        const errors = await Promise.all([direct, redirected]);

        // Assert
        expect(request).toHaveBeenCalledOnce();
        expect(wire.abort).toHaveBeenCalledOnce();
        expect(wire.followRedirect).not.toHaveBeenCalled();
        for (const error of errors) expect(error).toMatchObject({ kind: 'loginHost' });
    },
);

it.each(['foreign', 'proxy', 'sso', 'repeat', 'missing'] as const)(
    'limits authentication for %s challenges',
    async (mode) => {
        // Arrange
        const { wire, response, send } = transport();
        const answer = vi.fn();
        const credentials =
            mode === 'sso'
                ? policy
                : {
                      ...policy,
                      username: 'test-user',
                      password: mode === 'missing' ? undefined : 'fixture',
                  };
        const challenge = {
            host: mode === 'foreign' ? 'other.example.org' : host.toUpperCase(),
            port: 443,
            isProxy: mode === 'proxy',
            scheme: 'negotiate',
        };

        // Act
        const pending = send({}, credentials).catch((e: unknown) => e);
        wire.emit('login', challenge, answer);
        if (mode === 'repeat') wire.emit('login', challenge, answer);
        response(401).emit('end');
        const result = await pending;

        // Assert
        expect(answer).toHaveBeenLastCalledWith();
        if (mode === 'repeat') expect(answer).toHaveBeenNthCalledWith(1, 'test-user', 'fixture');
        if (mode === 'proxy' || mode === 'sso') expect(result).toMatchObject({ status: 401 });
        else expect(result).toMatchObject({ kind: mode === 'foreign' ? 'loginHost' : 'auth' });
    },
);

it.each([
    'ERR_NAME_NOT_RESOLVED',
    'ERR_INTERNET_DISCONNECTED',
    'ERR_CONNECTION_RESET',
    'ERR_PROXY_CONNECTION_FAILED',
    'ERR_HTTP2_PROTOCOL_ERROR',
    'ERR_EMPTY_RESPONSE',
    'ERR_BLOCKED_BY_CLIENT',
    'ERR_OTHER',
    'unexpected',
])('maps %s without exposing server text', async (code) => {
    // Arrange
    const { wire, send } = transport();

    // Act
    const pending = send().catch((e: unknown) => e);
    wire.emit('error', new Error(`${code} private message`));
    const result = await pending;

    // Assert
    expect(result).toMatchObject({ kind: 'network', detail: `${code} private message` });
    expect(String(result)).not.toContain('private message');
});

it.each(['ERR_INVALID_AUTH_CREDENTIALS', 'ERR_TOO_MANY_RETRIES'])(
    'reports rejected sign-in for %s',
    async (code) => {
        // Arrange
        const { wire, send } = transport();

        // Act
        const pending = send({}, { ...policy, username: 'user' }).catch((e: unknown) => e);
        wire.emit('login', { host, port: 443 }, vi.fn());
        wire.emit('error', new Error(code));
        const result = await pending;

        // Assert
        expect(result).toMatchObject({ kind: 'auth' });
    },
);

it.each(['timeout', 'stream', 'limit', 'cancel', 'before'] as const)(
    'settles once and clears timeouts on %s',
    async (mode) => {
        // Arrange
        vi.useFakeTimers();
        const { wire, send, response, state } = transport();
        const controller = new AbortController();
        const reason = new OwaError('other', 'changed');
        if (mode === 'before') controller.abort(reason);

        // Act
        const pending = send({ signal: controller.signal, timeoutMs: 100 }).catch(
            (e: unknown) => e,
        );
        const res = response();
        if (mode === 'timeout') vi.advanceTimersByTime(101);
        if (mode === 'cancel') controller.abort();
        if (mode === 'limit') res.emit('data', Buffer.alloc(8_388_609));
        if (mode === 'stream') res.emit('error', new Error('closed'));
        if (mode !== 'before') res.emit('end');
        const error = await pending;

        // Assert
        expect(error).toBeInstanceOf(OwaError);
        if (mode === 'before') expect(error).toBe(reason);
        if (mode === 'limit') expect(error).toBeInstanceOf(OwaResponseLimitError);
        expect(wire.abort).toHaveBeenCalledTimes(
            ['cancel', 'timeout', 'limit'].includes(mode) ? 1 : 0,
        );
        expect(state.active ?? 0).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
    },
);

it.each(['cached', 'direct', 'ssl', 'probe failed'] as const)(
    'attributes certificate errors without replaying the request (%s)',
    async (mode) => {
        // Arrange
        const { wire, send, state } = transport();
        if (mode === 'probe failed')
            vi.mocked(inspectCertificate).mockRejectedValue(new Error('offline'));
        else vi.mocked(inspectCertificate).mockResolvedValue(certificate);

        // Act
        const pending = send().catch((e: unknown) => e);
        if (mode === 'direct') state.current!.rejected = certificate;
        wire.emit(
            'error',
            new Error(mode === 'ssl' ? 'ERR_SSL_PROTOCOL_ERROR' : 'ERR_CERT_DATE_INVALID'),
        );
        const error = await pending;

        // Assert
        expect(error).toMatchObject({
            kind: 'certificate',
            cert: mode === 'cached' || mode === 'direct' ? certificate : undefined,
        });
        expect(request).toHaveBeenCalledOnce();
        expect(inspectCertificate).toHaveBeenCalledTimes(
            mode === 'cached' || mode === 'probe failed' ? 1 : 0,
        );
    },
);

it.each([true, false])(
    'scopes the verifier and integrated authentication to the configured host (%s)',
    (windows) => {
        // Arrange
        const allow = vi.fn();
        type VerifyRequest = Parameters<
            NonNullable<Parameters<Session['setCertificateVerifyProc']>[0]>
        >[0];
        type Verify = (req: Partial<VerifyRequest>, callback: (code: number) => void) => void;
        const register = vi.fn<(verify: Verify) => void>();
        const ses = {
            allowNTLMCredentialsForDomains: allow,
            setCertificateVerifyProc: register,
        } as unknown as Session;
        const state: CertState = { current: {} };
        const callback = vi.fn();
        const cert = { fingerprint: 'test', validExpiry: 1_800_000_000 } as Electron.Certificate;

        // Act
        configureSession(ses, host, { useWindowsAuth: windows, trustedFingerprint: 'test' }, state);
        const verify = register.mock.calls[0][0];
        verify({ hostname: host, errorCode: 0, certificate: cert }, callback);
        verify({ hostname: host, errorCode: -201, certificate: cert }, callback);
        verify({ hostname: 'other.example.org', errorCode: -201, certificate: cert }, callback);
        verify(
            {
                hostname: host,
                errorCode: -201,
                verificationResult: 'net::ERR_CERT_DATE_INVALID',
                certificate: { ...cert, fingerprint: 'other' },
            },
            callback,
        );

        // Assert
        expect(allow).toHaveBeenCalledWith(windows ? host : '');
        expect(callback.mock.calls).toEqual([[-3], [0], [-3], [-3]]);
        expect(state.current?.rejected?.fingerprint).toBe('other');
    },
);
