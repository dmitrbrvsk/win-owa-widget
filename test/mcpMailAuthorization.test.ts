import { afterEach, expect, it, vi } from 'vitest';

import { CalendarService } from '../src/main/calendar-service';
import { sendRequest } from '../src/main/owa/http';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';

import { response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

// Exercise the real session, account gate, request builders and retry paths without a live mailbox.
vi.mock('electron', () => ({
    session: {
        fromPartition: () => ({
            setUserAgent: vi.fn(),
            clearAuthCache: vi.fn(),
            closeAllConnections: vi.fn(),
            clearStorageData: vi.fn(),
            cookies: { get: () => Promise.resolve([{ value: 'canary-1' }]) },
        }),
    },
}));
vi.mock('../src/main/owa/http', async () => ({
    OwaError: (await import('../src/main/owa/errors')).OwaError,
    configureSession: vi.fn(),
    sendRequest: vi.fn(),
}));
vi.mock('../src/main/log', () => ({ log: { warn: vi.fn(), info: vi.fn() } }));
vi.mock('../src/main/account-data', () => ({ AccountData: vi.fn() }));
vi.mock('../src/main/sync-scheduler', () => ({
    SyncScheduler: class {
        start = vi.fn();
        stop = vi.fn();
    },
}));
vi.mock('../src/main/store', () => ({
    loadSettings: () => ({
        ...DEFAULT_SETTINGS,
        account: { serverUrl: 'https://mail.example.test', useWindowsAuth: true },
    }),
    loadEventCache: () => [],
}));

const wire = vi.mocked(sendRequest);
const draft = { kind: 'new', to: ['a@example.test'], subject: 'Plan', body: 'Hello' };
const calendars: CalendarService[] = [];
function calendar() {
    const service = new CalendarService(false);
    service.start();
    calendars.push(service);
    return service;
}
afterEach(() => {
    for (const service of calendars.splice(0)) service.stop();
    wire.mockReset();
});

const login = {
    ...response('<form name="auth_logon">Log in</form>'),
    headers: { 'content-type': 'text/html' },
};
it.each([
    login,
    { ...response(''), url: 'https://mail.example.test/owa/auth/logon.aspx' },
    response('', 440),
])('renews the session once for an expired attachment request %#', async (stale) => {
    const service = calendar();
    wire.mockResolvedValueOnce(response('signed in'))
        .mockResolvedValueOnce(stale)
        .mockResolvedValueOnce(response('signed in again'))
        .mockResolvedValueOnce(response('bytes'));

    const file = await service.withMail((mail) => mail.attachment('file'));

    expect(file.toString()).toBe('bytes');
    expect(wire).toHaveBeenCalledTimes(4);
    expect(service.sync.phase).not.toBe('error');
});
it('does not latch a bad password when the file endpoint still serves HTML after successful authentication', async () => {
    const service = calendar();
    wire.mockResolvedValueOnce(response('ok'))
        .mockResolvedValueOnce(login)
        .mockResolvedValueOnce(response('ok'))
        .mockResolvedValueOnce(login);

    const download = service.withMail((mail) => mail.attachment('file'));

    await expect(download).rejects.toMatchObject({ kind: 'server' });
    expect(wire).toHaveBeenCalledTimes(4);
    await expect(service.withMail(() => Promise.resolve('available'))).resolves.toBe('available');
    expect(service.sync.phase).not.toBe('error');
});

it('treats a link to webmail next to a form as file content', async () => {
    const service = calendar();
    const file = '<form action="/filter"></form><a href="/owa/auth/logon.aspx">Mail</a>';
    wire.mockResolvedValueOnce(response('ok')).mockResolvedValueOnce({
        ...response(file),
        headers: login.headers,
    });

    const content = await service.withMail((mail) => mail.attachment('file'));

    expect(content.toString()).toBe(file);
    expect(wire).toHaveBeenCalledTimes(2);
});

it.each([
    ['prepare_mail', draft],
    ['move_mail', { folder: 'archive' }],
    ['set_mail_flag', { flagged: true }],
    ['set_mail_read', { read: true }],
] as const)('checks grants again after HTTP 440 before repeating %s', async (name, options) => {
    const { ctx, call, confirm, fake } = await setup(calendar());
    wire.mockResolvedValueOnce(response('ok')).mockResolvedValueOnce(
        response({ Body: { Conversations: [fake.conversation] } }),
    );
    const [row] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const args = name === 'prepare_mail' ? draft : { ...options, thread_ids: [row.thread_id] };
    wire.mockResolvedValueOnce(response('', 440)).mockImplementationOnce(() => {
        Object.assign(ctx.access, {
            allowMailSend: false,
            allowMailMark: false,
            allowMailArrange: false,
        });
        return Promise.resolve(response('signed in again'));
    });

    await call(name, args, true);

    expect(confirm).toHaveBeenCalledOnce();
    expect(wire).toHaveBeenCalledTimes(4);
    expect(wire.mock.calls.at(-1)?.[1].url).toMatch(/\/owa\/$/);
});

it('cancels a confirmed send while the first login is pending', async () => {
    const { sdk, handle, confirm } = await setup(calendar());
    const pending = Promise.withResolvers<ReturnType<typeof response>>();
    wire.mockReturnValueOnce(pending.promise);
    void sdk.exchange('tools/call', { name: 'prepare_mail', arguments: draft });
    await vi.waitFor(() => expect(wire).toHaveBeenCalledOnce());
    const request = handle.mock.calls[0][2];

    sdk.cancelLatest();
    try {
        await vi.waitFor(() => expect(() => request.assertActive()).toThrow());
    } finally {
        pending.resolve(response('signed in'));
    }

    await vi.waitFor(() => expect(handle.mock.settledResults[0].type).toBe('rejected'));
    expect(confirm).toHaveBeenCalledOnce();
    expect(wire).toHaveBeenCalledOnce();
});
