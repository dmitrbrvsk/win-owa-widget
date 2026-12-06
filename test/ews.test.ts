/* eslint max-classes-per-file: ["error", 2] -- The transport fixture needs a request class and its matching event emitter. */
// The two EWS calls that change something on the server (CreateItem of a meeting, the RSVP) and the
// response limits around them. A server's answer is not trusted here: these tests feed the client
// what a compromised or broken Exchange can answer and check that nothing is sent twice and that
// nothing is reported as done unless the server said so.
import { type Session } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeCall {
    method: string;
    url: string;
    body: string;
}

interface FakeReply {
    status?: number;
    headers?: Record<string, string>;
    body?: string;
    /** A body of this many bytes instead of `body`: for the response size limit. */
    bytes?: number;
}

/** The fake Exchange the mocked Chromium stack answers from: one scripted reply per request. */
const srv = vi.hoisted(
    (): {
        calls: FakeCall[];
        lifecycle: string[];
        reply: (call: FakeCall) => FakeReply;
        canary: string | undefined;
    } => ({
        calls: [],
        lifecycle: [],
        reply: () => ({}),
        canary: 'canary-1',
    }),
);

vi.mock('electron', () => {
    type Listener = (...args: unknown[]) => void;
    class Emitter {
        private readonly listeners = new Map<string, Listener[]>();
        on(event: string, fn: Listener): this {
            const list = this.listeners.get(event) ?? [];
            list.push(fn);
            this.listeners.set(event, list);
            return this;
        }
        emit(event: string, ...args: unknown[]): void {
            for (const fn of this.listeners.get(event) ?? []) fn(...args);
        }
    }

    class FakeRequest extends Emitter {
        private sent = '';
        constructor(private readonly opts: { method?: string; url: string }) {
            super();
        }
        // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Mock interface delegates to shared test state instead of a real Electron session.
        setHeader = (): void => {};
        write(chunk: string): void {
            this.sent += chunk;
        }
        // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Mock interface delegates to shared test state instead of a real Electron session.
        abort = (): void => {
            srv.lifecycle.push('abort');
        };
        // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Mock interface delegates to shared test state instead of a real Electron session.
        followRedirect = (): void => {};
        end(): void {
            srv.lifecycle.push('request');
            setTimeout(() => {
                const call = {
                    method: this.opts.method ?? 'GET',
                    url: this.opts.url,
                    body: this.sent,
                };
                srv.calls.push(call);
                const reply = srv.reply(call);
                const res = new Emitter() as Emitter & {
                    statusCode: number;
                    headers: Record<string, string>;
                };
                res.statusCode = reply.status ?? 200;
                res.headers = reply.headers ?? {};
                this.emit('response', res);
                setTimeout(() => {
                    if (reply.bytes) res.emit('data', Buffer.alloc(reply.bytes, 0x61));
                    else if (reply.body) res.emit('data', Buffer.from(reply.body, 'utf8'));
                    res.emit('end');
                }, 0);
            }, 0);
        }
    }

    const ses = {
        clearStorageData: () => {
            srv.lifecycle.push('storage');
            return Promise.resolve();
        },
        clearAuthCache: () => {
            srv.lifecycle.push('auth-cache');
            return Promise.resolve();
        },
        closeAllConnections: () => {
            srv.lifecycle.push('connections');
            return Promise.resolve();
        },
        setUserAgent: () => {},
        allowNTLMCredentialsForDomains: () => {},
        setCertificateVerifyProc: () => {},
        cookies: {
            get: () =>
                Promise.resolve(
                    srv.canary
                        ? [{ name: 'X-OWA-CANARY', value: srv.canary, domain: 'mail.example.com' }]
                        : [],
                ),
        },
    };

    return {
        net: { request: (opts: { method?: string; url: string }) => new FakeRequest(opts) },
        session: { fromPartition: () => ses },
        // The log must not touch the file system or the console from a test; every write is guarded.
        app: {
            isPackaged: true,
            getPath: () => {
                throw new Error('no log in tests');
            },
        },
    };
});

const { OwaClient } = await import('../src/main/owa/client');
const { sendRequest } = await import('../src/main/owa/http');
const { OwaError } = await import('../src/main/owa/errors');
const { parseRsvpResponse, rsvpFailureText } = await import('../src/main/owa/payloads');

const BASE = 'https://mail.example.com';
const ORIGIN = 'mail.example.com';

/** An EWS answer, as the server writes it: the namespace prefix is its choice, not ours. */
function ewsAnswer(responseClass: string, code?: string, prefix = 'm'): string {
    const p = prefix ? `${prefix}:` : '';
    return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <${p}CreateItemResponse>
      <${p}ResponseMessages>
        <${p}CreateItemResponseMessage ResponseClass="${responseClass}">
          ${code ? `<${p}ResponseCode>${code}</${p}ResponseCode>` : ''}
          <${p}Items/>
        </${p}CreateItemResponseMessage>
      </${p}ResponseMessages>
    </${p}CreateItemResponse>
  </s:Body>
</s:Envelope>`;
}

const ewsCalls = () => srv.calls.filter((c) => c.url.includes('/EWS/Exchange.asmx'));

function client() {
    return new OwaClient({ serverUrl: BASE, partition: 'test-owa', useWindowsAuth: true });
}

const MEETING = {
    title: 'Синк',
    start: '2026-10-08T07:00:00.000Z',
    end: '2026-10-08T07:30:00.000Z',
    requiredAttendees: [] as string[],
    optionalAttendees: [] as string[],
    location: '',
    body: '',
    recurrence: { kind: 'none' as const },
};

beforeEach(() => {
    srv.calls.length = 0;
    srv.canary = 'canary-1';
    srv.reply = () => ({ status: 200, body: '' });
});

describe('createMeeting: a time zone Exchange refuses', () => {
    it('repeats the request without the zone when the meeting mails nobody', async () => {
        const answers = [ewsAnswer('Error', 'ErrorTimeZone'), ewsAnswer('Success', 'NoError')];
        srv.reply = (c) =>
            c.url.includes('/EWS/')
                ? { status: 200, body: answers.shift() ?? '' }
                : { status: 200, body: '' };

        await client().createMeeting({ ...MEETING });

        const ews = ewsCalls();
        expect(ews).toHaveLength(2);
        expect(ews[0].body).toContain('SendMeetingInvitations="SendToNone"');
        expect(ews[0].body).toContain('TimeZoneContext');
        expect(ews[1].body).not.toContain('TimeZoneContext');
    });

    it('never repeats the request when the meeting has attendees: the invitations may be out', async () => {
        srv.reply = (c) =>
            c.url.includes('/EWS/')
                ? { status: 200, body: ewsAnswer('Error', 'ErrorTimeZone') }
                : { status: 200, body: '' };

        const e = await client()
            .createMeeting({ ...MEETING, requiredAttendees: ['a@example.com'] })
            .then(
                () => {},
                (err: unknown) => err,
            );

        expect(e).toBeInstanceOf(OwaError);
        expect((e as InstanceType<typeof OwaError>).kind).toBe('server');
        expect((e as Error).message).toMatch(/часовой пояс/);
        expect((e as Error).message).toMatch(/проверьте календарь/i);
        expect(ewsCalls()).toHaveLength(1);
    });

    it('does not repeat for an optional attendee either, whatever the code looks like', async () => {
        srv.reply = (c) =>
            c.url.includes('/EWS/')
                ? { status: 200, body: ewsAnswer('Error', 'ErrorInvalidTimeZoneValue') }
                : { status: 200, body: '' };

        await expect(
            client().createMeeting({ ...MEETING, optionalAttendees: ['b@example.com'] }),
        ).rejects.toThrow(/часовой пояс/);
        expect(ewsCalls()).toHaveLength(1);
    });
});

describe('parseRsvpResponse', () => {
    it('needs an explicit success, whatever prefix the server uses', () => {
        expect(parseRsvpResponse(ewsAnswer('Success', 'NoError'))).toEqual({ ok: true });
        expect(parseRsvpResponse(ewsAnswer('Success', 'NoError', 'messages'))).toEqual({
            ok: true,
        });
        expect(parseRsvpResponse(ewsAnswer('Success', undefined, ''))).toEqual({ ok: true });
    });

    it('reads an error answer written with another prefix or none', () => {
        expect(parseRsvpResponse(ewsAnswer('Error', 'ErrorAccessDenied', 'messages'))).toEqual({
            ok: false,
            code: 'ErrorAccessDenied',
        });
        expect(parseRsvpResponse(ewsAnswer('Error', 'ErrorAccessDenied', ''))).toEqual({
            ok: false,
            code: 'ErrorAccessDenied',
        });
        expect(parseRsvpResponse(ewsAnswer('Warning', 'ErrorStaleObject'))).toEqual({
            ok: false,
            code: 'ErrorStaleObject',
        });
    });

    it('refuses a success class that carries an error code, and an answer with no class at all', () => {
        expect(parseRsvpResponse(ewsAnswer('Success', 'ErrorAccessDenied'))).toEqual({
            ok: false,
            code: 'ErrorAccessDenied',
        });
        expect(parseRsvpResponse('<m:ResponseCode>NoError</m:ResponseCode>')).toEqual({
            ok: false,
            code: 'NoError',
        });
    });

    it('refuses anything that is not an EWS answer', () => {
        expect(parseRsvpResponse('<html><body><h1>403 Forbidden</h1></body></html>')).toEqual({
            ok: false,
            code: undefined,
        });
        expect(parseRsvpResponse('')).toEqual({ ok: false, code: undefined });
        expect(
            parseRsvpResponse(
                '<s:Envelope><s:Body><s:Fault><faultstring>oops</faultstring></s:Fault></s:Body></s:Envelope>',
            ),
        ).toEqual({ ok: false, code: undefined });
        // A code that is not a plain identifier is the server's text, never shown and never a success.
        expect(parseRsvpResponse(ewsAnswer('Success', 'не удалось'))).toEqual({
            ok: false,
            code: undefined,
        });
    });

    it('names the code when there is one and warns about the calendar when there is not', () => {
        expect(rsvpFailureText('ErrorAccessDenied')).toBe('Exchange: ErrorAccessDenied');
        // eslint-disable-next-line unicorn/no-useless-undefined -- The parameter is required by TypeScript; explicit undefined tests absent input.
        expect(rsvpFailureText(undefined)).toMatch(/календар/i);
    });
});

describe('respond', () => {
    it('reports an error answer written with another namespace prefix', async () => {
        srv.reply = (c) =>
            c.url.includes('/EWS/')
                ? { status: 200, body: ewsAnswer('Error', 'ErrorAccessDenied', 'messages') }
                : { status: 200, body: '' };
        await expect(client().respond('AAMk1', undefined, 'accept')).rejects.toThrow(
            'Exchange: ErrorAccessDenied',
        );
    });

    it('reports an HTML error page instead of calling the invitation answered', async () => {
        srv.reply = (c) =>
            c.url.includes('/EWS/')
                ? { status: 200, body: '<html><body>Access blocked by policy</body></html>' }
                : { status: 200, body: '' };
        await expect(client().respond('AAMk1', undefined, 'decline')).rejects.toThrow(
            /не подтвердил ответ/,
        );
    });

    it('accepts an answer whose success is explicit, with any prefix', async () => {
        srv.reply = (c) =>
            c.url.includes('/EWS/')
                ? { status: 200, body: ewsAnswer('Success', 'NoError', 'messages') }
                : { status: 200, body: '' };
        await expect(client().respond('AAMk1', 'CK1', 'tentative')).resolves.toBeUndefined();
        expect(ewsCalls()).toHaveLength(1);
    });

    it('still repeats a stale change key once, without the change key', async () => {
        const answers = [ewsAnswer('Error', 'ErrorStaleObject'), ewsAnswer('Success', 'NoError')];
        srv.reply = (c) =>
            c.url.includes('/EWS/')
                ? { status: 200, body: answers.shift() ?? '' }
                : { status: 200, body: '' };

        await client().respond('AAMk1', 'CK1', 'accept');

        const ews = ewsCalls();
        expect(ews).toHaveLength(2);
        expect(ews[0].body).toContain('ChangeKey="CK1"');
        expect(ews[1].body).not.toContain('ChangeKey');
    });
});

describe('response body', () => {
    const creds = { host: ORIGIN, port: 443, origin: ORIGIN };
    const fakeSession = {} as unknown as Session;

    it('decodes the body once, however often text() is read', async () => {
        srv.reply = () => ({ status: 200, body: 'привет' });
        const res = await sendRequest(fakeSession, { url: `${BASE}/owa/` }, creds, {});

        const spy = vi.spyOn(Buffer.prototype, 'toString');
        const first = res.text();
        const second = res.text();
        const decodes = spy.mock.calls.filter(([encoding]) => encoding === 'utf8').length;
        spy.mockRestore();

        expect(first).toBe('привет');
        expect(second).toBe(first);
        expect(decodes).toBe(1);
    });

    it('refuses a body over the 8 MB limit', async () => {
        srv.reply = () => ({ status: 200, bytes: 9 * 1024 * 1024 });
        const onResponse = vi.fn();
        await expect(
            sendRequest(fakeSession, { url: `${BASE}/owa/`, onResponse }, creds, {}),
        ).rejects.toThrow('Сервер прислал слишком большой ответ');
        expect(onResponse).toHaveBeenCalledOnce(); // TLS and response headers succeeded before the body failed.
    });
});

it('reports transport acceptance separately from a verified OWA session', async () => {
    const stages: string[] = [];
    const connected = new OwaClient({
        serverUrl: BASE,
        useWindowsAuth: true,
        onConnectionStage: (stage) => stages.push(stage),
    });
    await connected.authenticate();
    expect(stages).toEqual(['server', 'certificate', 'auth']);
    stages.length = 0;
    srv.canary = undefined;
    const rejected = new OwaClient({
        serverUrl: BASE,
        useWindowsAuth: true,
        onConnectionStage: (stage) => stages.push(stage),
    });
    await expect(rejected.authenticate()).rejects.toThrow();
    expect(stages).toContain('server');
    expect(stages).toContain('certificate');
    expect(stages).not.toContain('auth');
});

it('cancels an in-flight HTTP request and rejects future work after disposal', async () => {
    const connection = new OwaClient({ serverUrl: BASE, useWindowsAuth: true });
    const promise = connection.authenticate();
    const checked = expect(promise).rejects.toThrow(/Запрос отменен/);
    connection.dispose();
    await checked;
    const before = srv.calls.length;
    await expect(connection.authenticate()).rejects.toThrow(/Запрос отменен/);
    expect(srv.calls).toHaveLength(before);
});
it('a cancellation signal rejects HTTP work without a request when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const before = srv.calls.length;
    await expect(
        sendRequest(
            {} as unknown as Session,
            { url: `${BASE}/owa/`, signal: controller.signal },
            { host: ORIGIN, port: 443, origin: ORIGIN },
            {},
        ),
    ).rejects.toThrow(/Запрос отменен/);
    expect(srv.calls).toHaveLength(before);
});

it('aborts an HTTP response already in progress', async () => {
    const controller = new AbortController();
    const request = sendRequest(
        {} as unknown as Session,
        { url: `${BASE}/owa/`, signal: controller.signal },
        { host: ORIGIN, port: 443, origin: ORIGIN },
        {},
    );
    const checked = expect(request).rejects.toThrow(/Запрос отменен/);
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    controller.abort();
    await checked;
});

it('clears HTTP authentication and pooled connections before a reused session sends a request', async () => {
    const offset = srv.lifecycle.length;
    const fresh = new OwaClient({ serverUrl: BASE, useWindowsAuth: true });
    await fresh.authenticate();
    const lifecycle = srv.lifecycle.slice(offset);
    expect(lifecycle).toContain('auth-cache');
    expect(lifecycle).toContain('connections');
    expect(lifecycle.indexOf('auth-cache')).toBeLessThan(lifecycle.indexOf('request'));
    expect(lifecycle.indexOf('connections')).toBeLessThan(lifecycle.indexOf('request'));
});

it('propagates Retry-After from a throttled calendar discovery request', async () => {
    srv.reply = (call) =>
        call.url.includes('GetCalendarFolders')
            ? { status: 503, headers: { 'retry-after': '120' } }
            : {};
    const selected = new OwaClient({ serverUrl: 'https://mail.example.com', useWindowsAuth: true });

    const retryAt: unknown = expect.any(Number);
    await expect(
        selected.fetchCalendarView(new Date(2026, 0, 1), new Date(2026, 0, 2)),
    ).rejects.toMatchObject({
        kind: 'server',
        status: 503,
        retryAt,
    });
    expect(srv.calls.some((call) => call.url.includes('GetCalendarView'))).toBe(false);
});

it.each(['authentication', 'a split calendar request'])(
    'aborts %s when the sync deadline expires',
    async (phase) => {
        const controller = new AbortController();
        let views = 0;
        const reached = new Promise<void>((resolve) => {
            srv.reply = (call) => {
                if (call.url.includes('GetCalendarView')) {
                    views += 1;
                    if (views === 2) resolve();
                    return { body: '{"Body":{"Items":[],"IncludesLastItemInRange":false}}' };
                }
                if (phase === 'authentication' && call.url.endsWith('/owa/')) resolve();
                return { body: '{}' };
            };
        });
        const offset = srv.lifecycle.length;
        const pending = client().fetchCalendarView(
            new Date(2026, 0, 1),
            new Date(2026, 0, 5),
            controller.signal,
        );
        const timeout = new OwaError('network', 'Calendar sync deadline expired');
        const rejected = expect(pending).rejects.toBe(timeout);

        await reached;
        controller.abort(timeout);
        await rejected;
        expect(srv.lifecycle.slice(offset)).toContain('abort');
        expect(views).toBe(phase === 'authentication' ? 0 : 2);
    },
);
