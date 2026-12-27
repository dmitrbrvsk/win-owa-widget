import { afterEach, expect, it, vi } from 'vitest';

import { CalendarService } from '../src/main/calendar-service';
import { OwaError } from '../src/main/owa/errors';
import { sendRequest } from '../src/main/owa/http';
import { OwaResponseLimitError } from '../src/main/owa/response-limit';
import { RequestQueue } from '../src/main/request-queue';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { htmlToText } from '../src/shared/html-text';

import { batch, response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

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
const timeout = () => new OwaError('network', 'Сервер не ответил вовремя');

it('queues parallel mail requests instead of refusing the fourth', async () => {
    const service = calendar();
    const gates = Array.from({ length: 4 }, () => Promise.withResolvers<number>());
    let started = 0;
    const calls = gates.map((gate) =>
        service.mail.run(() => {
            started += 1;
            return gate.promise;
        }),
    );

    await vi.waitFor(() => expect(started).toBe(3));
    gates[0].resolve(0);
    await vi.waitFor(() => expect(started).toBe(4));
    for (const [index, gate] of gates.entries()) gate.resolve(index);

    await expect(Promise.all(calls)).resolves.toEqual([0, 1, 2, 3]);
});

it('never spends the budget of meeting cards and answers on mail', async () => {
    const service = calendar();
    const { runtime } = service as unknown as {
        runtime: { requestGate: { enter: () => () => void } };
    };
    const enter = vi.spyOn(runtime.requestGate, 'enter');

    await service.mail.run(() => Promise.resolve('read'));

    expect(enter).not.toHaveBeenCalled();
});

it('refuses reads over the budget but lets a confirmed change through', async () => {
    const queue = new RequestQueue(1, 1, 60_000);
    (await queue.enter())();

    await expect(queue.enter()).rejects.toHaveProperty('retryAt');
    const release = await queue.enter(true);
    release();
});

it('drops queued mail when the account changes before its turn', async () => {
    const service = calendar();
    const gate = Promise.withResolvers<string>();
    const busy = Array.from({ length: 3 }, () => service.mail.run(() => gate.promise));
    const late = vi.fn(() => Promise.resolve('late'));
    const queued = service.mail.run(late);

    service.stop();
    gate.resolve('done');

    const results = await Promise.allSettled([...busy, queued]);
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(late).not.toHaveBeenCalled();
});

it('says the email was not sent when sign-in fails before the request', async () => {
    const { call } = await setup(calendar());
    wire.mockRejectedValue(timeout());

    const result = await call('prepare_mail', draft, true);

    expect(result.message).toBe('Email not sent. No connection to Exchange. Try again later.');
});

it('keeps an interrupted send unconfirmed', async () => {
    const { call } = await setup(calendar());
    wire.mockResolvedValueOnce(response('ok')).mockRejectedValueOnce(timeout());

    const result = await call('prepare_mail', draft, true);

    expect(result.message).toContain('Send unconfirmed');
});

it.each([
    ['move_mail', { folder: 'archive' }],
    ['set_mail_read', { read: true }],
    ['set_mail_flag', { flagged: true }],
] as const)('separates an interrupted %s from one that never started', async (name, options) => {
    const { call, fake } = await setup(calendar());
    wire.mockResolvedValueOnce(response('ok')).mockResolvedValueOnce(
        response({ Body: { Conversations: [fake.conversation] } }),
    );
    const [row] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const args = { ...options, thread_ids: [row.thread_id] };

    wire.mockRejectedValueOnce(timeout());
    const interrupted = await call(name, args, true);
    wire.mockRejectedValueOnce(
        new OwaError('network', 'offline', undefined, 'net::ERR_INTERNET_DISCONNECTED'),
    );
    const offline = await call(name, args, true);

    expect(interrupted.message).toContain('Change unconfirmed');
    expect(offline.message).toContain('No messages changed.');
});

it.each([
    [batch({ ResponseClass: 'Error', ResponseCode: 'ErrorItemNotFound' }), 'not_found', 'moved'],
    [new OwaResponseLimitError(), 'unavailable', 'too much data'],
    [timeout(), 'unavailable', 'No connection'],
    [new OwaError('server', 'private-text', 503), 'unavailable', 'busy'],
    [new OwaError('server', 'private-text'), 'unavailable', 'could not complete'],
])('explains a failed read to the client %#', async (failure, code, text) => {
    const { call, fake } = await setup();
    const [row] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const thread = await call('get_mail_thread', { thread_id: row.thread_id });
    const [message] = thread.messages as Array<{ message_id: string }>;
    if (failure instanceof Error) fake.service.mockRejectedValueOnce(failure);
    else fake.service.mockResolvedValueOnce(failure);

    const result = await call('get_mail_message', { message_id: message.message_id }, true);

    expect(result.error_code).toBe(code);
    expect(result.message).toContain(text);
});

it('keeps the lines of a message and ignores line breaks of the HTML source', async () => {
    const { call, fake } = await setup();
    fake.message.Body.Value =
        '<p>Первый\r\nабзац</p>\r\n<ul><li>один</li><li>два</li></ul><table><tr><td>План</td><td>Факт</td></tr><tr><td>1</td><td>2</td></tr></table>';
    const [row] = (await call('list_mail')).threads as Array<{ thread_id: string }>;

    const thread = await call('get_mail_thread', { thread_id: row.thread_id });

    const [{ text }] = thread.messages as Array<{ text: string }>;
    expect(text.split('\n').filter(Boolean)).toEqual([
        'Первый абзац',
        'один',
        'два',
        'План\tФакт',
        '1\t2',
    ]);
    expect(htmlToText('<pre>a\n  b</pre>c')).toBe('a\nb\nc');
});
