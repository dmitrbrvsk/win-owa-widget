import { type Session } from 'electron';
import { describe, expect, it, vi } from 'vitest';

import { BASE, client, ORIGIN, OwaClient, OwaError, sendRequest, srv } from './ewsFixtures';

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
