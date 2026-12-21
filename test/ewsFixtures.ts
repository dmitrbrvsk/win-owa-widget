/* eslint max-classes-per-file: ["error", 2] -- The transport fixture needs a request class and its matching event emitter. */
import { beforeEach, vi } from 'vitest';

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

export const BASE = 'https://mail.example.com';

export const ORIGIN = 'mail.example.com';

/** An EWS answer, as the server writes it: the namespace prefix is its choice, not ours. */
export function ewsAnswer(responseClass: string, code?: string, prefix = 'm'): string {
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

export const ewsCalls = () => srv.calls.filter((c) => c.url.includes('/EWS/Exchange.asmx'));

export function client() {
    return new OwaClient({ serverUrl: BASE, partition: 'test-owa', useWindowsAuth: true });
}

export const MEETING = {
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
export { srv };

export { sendRequest, OwaClient, OwaError, parseRsvpResponse, rsvpFailureText };
