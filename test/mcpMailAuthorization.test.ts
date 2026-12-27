import { afterEach, expect, it, vi } from 'vitest';

import { CalendarService } from '../src/main/calendar-service';
import { MailSession } from '../src/main/mail-session';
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

    const file = await service.mail.run((mail) => mail.attachment('file'));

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

    const download = service.mail.run((mail) => mail.attachment('file'));

    await expect(download).rejects.toMatchObject({ kind: 'server' });
    expect(wire).toHaveBeenCalledTimes(4);
    await expect(service.mail.run(() => Promise.resolve('available'))).resolves.toBe('available');
    expect(service.sync.phase).not.toBe('error');
});

it('treats a link to webmail next to a form as file content', async () => {
    const service = calendar();
    const file = '<form action="/filter"></form><a href="/owa/auth/logon.aspx">Mail</a>';
    wire.mockResolvedValueOnce(response('ok')).mockResolvedValueOnce({
        ...response(file),
        headers: login.headers,
    });

    const content = await service.mail.run((mail) => mail.attachment('file'));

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

const accepted =
    '<m:CreateItemResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode></m:CreateItemResponseMessage>';

it('uses the same signed-in account for MCP, scheduled mail and the opt-in inbox', async () => {
    const service = calendar();
    const { call } = await setup(service);
    const check = vi.fn();
    const letter = { ...draft, kind: 'new' as const, cc: [] };
    const desktop = { ...letter, bodyType: 'Text' as const };
    wire.mockResolvedValueOnce(response('signed in')).mockResolvedValue(response(accepted));

    await expect(service.mail.desktop.sendMail(desktop, check)).rejects.toThrow('Mail is disabled');
    expect(wire).not.toHaveBeenCalled();
    await call('prepare_mail', draft);
    await service.mail.send(letter, check);
    service.settings = { ...service.settings, mailEnabled: true };
    await service.mail.desktop.sendMail(desktop, check);

    expect(wire).toHaveBeenCalledTimes(4);
    const requests = wire.mock.calls.slice(1).map(([, request]) => request);
    for (const request of requests) {
        expect(request.url).toMatch(/\/EWS\/Exchange.asmx$/);
        expect(request.body).toContain('SendAndSaveCopy');
        expect(request.body).toContain(draft.to[0]);
    }
    expect(requests[0].body).toBe(requests[1].body);
    expect(requests[2].body).toContain('<t:Body BodyType="Text">Hello</t:Body>');
});

it('stops desktop delivery when privacy is enabled while renewing a session', async () => {
    const service = calendar();
    service.settings = { ...service.settings, mailEnabled: true };
    wire.mockResolvedValueOnce(response('signed in'))
        .mockResolvedValueOnce(response('', 440))
        .mockImplementationOnce(async () => {
            service.settings = { ...service.settings, privacyMode: true };
            return response('signed in again');
        });
    const delivery = service.mail.desktop.sendMail(
        { ...draft, kind: 'new', cc: [], bodyType: 'Text' },
        () => {},
    );
    await expect(delivery).rejects.toThrow('Mail is disabled');
    expect(wire).toHaveBeenCalledTimes(3);
});

it('reports a lost desktop response as uncertain without submitting a second request', async () => {
    const service = calendar();
    service.settings = { ...service.settings, mailEnabled: true };
    const session = new MailSession(
        () => ({ key: 'work', label: 'Work', backend: service.mail.desktop, check: () => {} }),
        async () => true,
    );
    wire.mockResolvedValueOnce(response('signed in')).mockResolvedValue(
        response(accepted.slice(0, -4)),
    );
    await expect(session.send('work', draft)).resolves.toEqual({ status: 'uncertain' });
    expect(wire).toHaveBeenCalledTimes(2);
});

it('reads an inbox page and sends a plain-text reply only to the refreshed Exchange address', async () => {
    const service = calendar();
    service.settings = { ...service.settings, mailEnabled: true };
    const envelope = (operation: string, value: string) =>
        `<Envelope><Body><${operation}Response><ResponseMessages><${operation}ResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode>${value}</${operation}ResponseMessage></ResponseMessages></${operation}Response></Body></Envelope>`;
    const items = (key: string, extra = '') =>
        `<Items><Message><ItemId Id="m1" ChangeKey="${key}"/><Subject>News</Subject>${extra}</Message></Items>`;
    wire.mockResolvedValueOnce(response('signed in'))
        .mockResolvedValueOnce(
            response(
                envelope(
                    'FindItem',
                    `<RootFolder IncludesLastItemInRange="true">${items('first')}</RootFolder>`,
                ),
            ),
        )
        .mockResolvedValueOnce(
            response(
                envelope(
                    'GetItem',
                    items(
                        'fresh',
                        '<ReplyTo><Mailbox><EmailAddress>reply@example.test</EmailAddress></Mailbox></ReplyTo>',
                    ),
                ),
            ),
        )
        .mockResolvedValueOnce(response(accepted));
    const session = new MailSession(
        () => ({ key: 'work', label: 'Work', backend: service.mail.desktop, check: () => {} }),
        async () => true,
    );
    await session.inbox('work', 0);
    const result = await session.send('work', {
        kind: 'reply',
        replyToId: 'm1',
        body: 'A & B',
        to: ['forged@example.test'],
    });
    expect(result.status).toBe('sent');
    expect(wire.mock.calls[2][1].body).toContain('<t:BodyType>Text</t:BodyType>');
    const sent = wire.mock.calls[3][1].body;
    expect(sent).toContain('<t:ReplyToItem>');
    expect(sent).toContain('ChangeKey="fresh"');
    expect(sent).toContain('reply@example.test');
    expect(sent).not.toContain('forged@example.test');
    expect(sent).toContain('BodyType="Text">A &amp; B');
});
