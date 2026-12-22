import { vi } from 'vitest';

import { OwaClient, type OwaClientOptions } from '../src/main/owa/client';
import { type HttpRequest, type HttpResponse } from '../src/main/owa/http';

const { partition, send } = vi.hoisted(() => ({
    partition: vi.fn(),
    send: vi.fn<(session: unknown, request: HttpRequest) => Promise<HttpResponse>>(),
}));
vi.mock('electron', () => ({ session: { fromPartition: partition } }));
vi.mock('../src/main/owa/http', async () => ({
    configureSession: vi.fn(),
    sendRequest: send,
    OwaError: (await import('../src/main/owa/errors')).OwaError,
    OwaResponseLimitError: class extends Error {},
}));
vi.mock('../src/main/owa/timezone', () => ({ windowsTimezoneId: async () => 'UTC' }));
vi.mock('../src/main/log', () => ({
    log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
    safeUrlForLog: () => '',
}));
const serverUrl = 'https://mail.example.org';
export function reply(body = '{"canary":"fixture"}', status = 200, path = '/owa/'): HttpResponse {
    return {
        body: Buffer.from(body),
        url: serverUrl + path,
        headers: { 'retry-after': '60' },
        redirects: [],
        status,
        text: () => body,
    };
}
export function connect(
    responses: Array<HttpResponse | Error>,
    options: Partial<OwaClientOptions> = {},
) {
    const stages = vi.fn();
    const cookies = vi
        .fn<() => Promise<Array<{ domain?: string; value: string }>>>()
        .mockResolvedValue([]);
    const session = {
        setUserAgent: vi.fn(),
        clearAuthCache: vi.fn(),
        clearStorageData: vi.fn(),
        closeAllConnections: vi.fn(),
        cookies: { get: cookies },
    };
    partition.mockReturnValue(session);
    send.mockReset().mockImplementation(async (_session, req) => {
        const response = responses.shift();
        if (!response) throw new Error(`Unexpected request: ${req.url}`);
        if (response instanceof Error) throw response;
        req.onResponse?.();
        return response;
    });
    const client = new OwaClient({
        serverUrl,
        useWindowsAuth: true,
        onConnectionStage: stages,
        ...options,
    });
    return {
        client,
        cookies,
        stages,
        session,
        requests: () => send.mock.calls.map(([, req]) => req),
    };
}

export { serverUrl, send };
