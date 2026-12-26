import { expect, it, vi } from 'vitest';

import { MailTools } from '../src/main/mcp/tools-mail';
import { OwaError } from '../src/main/owa/errors';
import { executeSearchPayload } from '../src/main/owa/mail-search-payloads';
import { htmlToText } from '../src/shared/html-text';

import { context, deps } from './mcpMailEnv';
import { batch, mailbox, response } from './mcpMailExchange';

it.each([
    { since: '2026-02-29' },
    { until: 'bad' },
    { since: '2026-01-03', until: '2026-01-02' },
    { since: '' },
])('rejects invalid search bounds %j before opening a search', async (args) => {
    const mail = deps();
    await expect(new MailTools(mail).handle('search_mail', args, context())).rejects.toMatchObject({
        code: 'invalid_argument',
    });
    expect(mail.search).not.toHaveBeenCalled();
});

it('preserves instant precision and excludes the midnight after the last requested day', () => {
    const result = executeSearchPayload(
        's',
        { text: '', from: [], receivedFrom: '2026-03-01T10:30:00+03:00', receivedTo: '2026-03-02' },
        0,
        1,
        'UTC',
    );
    const restrictions = JSON.stringify(result.Body.SearchRestrictions);
    expect(restrictions).toContain('2026-03-01T07:30:00.000Z');
    expect(restrictions).toContain(new Date(2026, 2, 3).toISOString());
    expect(restrictions).toContain('IsLessThan:#Exchange');
});

it('ends a failed search without masking the original failure', async () => {
    const { service, client, success } = mailbox();
    service
        .mockResolvedValueOnce(batch(success))
        .mockRejectedValueOnce(new Error('offline'))
        .mockRejectedValueOnce(new Error('cleanup'));
    await expect(client.search({ text: 'example', from: [] }, 0, 10)).rejects.toThrow('offline');
    expect(service.mock.calls.map(([name]) => name)).toEqual([
        'StartSearchSession',
        'ExecuteSearch',
        'EndSearchSession',
    ]);
});

it('counts only successful items in a mixed update, even when the first row fails', async () => {
    const { service, client, success } = mailbox();
    const bad = { ResponseClass: 'Error', ResponseCode: 'ErrorItemNotFound', ItemId: { Id: 'a' } };
    const good = { ...success, ItemId: { Id: 'b', ChangeKey: 'new' } };
    const refs = [{ id: 'a' }, { id: 'b' }];
    service.mockResolvedValueOnce(batch(bad, good)).mockResolvedValueOnce(batch(good, bad));
    const mark = () => client.updateItems(refs, { field: 'IsRead', isRead: true });
    expect(await mark()).toEqual([{ id: 'b', changeKey: 'new' }]);
    expect(await mark()).toEqual([{ id: 'b', changeKey: 'new' }]);
});

it('does not count a failed move with a stale item id as successful', async () => {
    const { service, client } = mailbox();
    service.mockResolvedValueOnce(
        batch({ ResponseClass: 'Error', Items: [{ ItemId: { Id: 'old' } }] }),
    );
    expect(await client.moveItems([{ id: 'old' }], 'archive')).toMatchObject([{ ok: false }]);
});

it('surfaces a direct Exchange error instead of returning an empty inbox', async () => {
    const { client, service } = mailbox();
    service.mockResolvedValueOnce(
        response({ Body: { ResponseClass: 'Error', ResponseCode: 'ErrorAccessDenied' } }),
    );
    await expect(client.conversations('inbox', undefined, false, 10)).rejects.toMatchObject({
        kind: 'server',
    });
});

it('falls back to system folders on missing session data but propagates auth failures', async () => {
    const { client, send, service } = mailbox();
    send.mockResolvedValueOnce(response({})).mockRejectedValueOnce(new OwaError('auth', 'expired'));
    service.mockResolvedValueOnce(batch({ ResponseClass: 'Error' }));
    expect((await client.folders())[0].name).toBe('Inbox');
    const count = service.mock.calls.length;
    expect(count).toBeGreaterThan(1);
    await expect(client.folders()).rejects.toMatchObject({ kind: 'auth' });
    expect(service).toHaveBeenCalledTimes(count);
});

it('rejects a partial HTTP download instead of claiming the file is complete', async () => {
    const { client, send } = mailbox();
    send.mockResolvedValueOnce(response('partial', 206));
    await expect(client.attachment('attachment')).rejects.toMatchObject({ kind: 'server' });
});

it('marks a clipped message as truncated, without splitting a Unicode character', async () => {
    const mail = deps();
    const thread = await mail.thread('c', 1);
    thread.messages[0].bodyHtml = `${'A'.repeat(15_999)}😀${'x'.repeat(5000)}`;
    vi.mocked(mail.thread).mockResolvedValue(thread);
    const tools = new MailTools(mail);
    const env = context();
    const page = await tools.handle('list_mail', {}, env);
    const [entry] = page?.threads as Array<{ thread_id: string }>;
    const result = await tools.handle('get_mail_thread', { thread_id: entry.thread_id }, env);
    const [message] = result?.messages as Array<{ text: string; text_truncated: boolean }>;
    expect(message.text_truncated).toBe(true);
    expect(message.text).toBe(message.text.toWellFormed());
});

it('keeps literal text next to entities and ignores non-content tags', () => {
    expect(htmlToText('A&B &amp; C<!--hidden--><style>.x{}</style>&#x1F600;')).toBe('A&B & C😀');
    expect(htmlToText('&constructor; &#12oops;')).toBe('&constructor; &#12oops;');
});

it('rejects expired or wrong-kind handles before reading a message or reading a thread', async () => {
    const mail = deps();
    const tools = new MailTools(mail);
    const env = context();
    const list = await tools.handle('list_mail', {}, env);
    const [first] = list?.threads as Array<{ thread_id: string }>;
    await expect(
        tools.handle('get_mail_message', { message_id: first.thread_id }, env),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
        new MailTools(mail).handle('get_mail_thread', { thread_id: first.thread_id }, env),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(mail.message).not.toHaveBeenCalled();
    expect(mail.thread).not.toHaveBeenCalled();
});

it('separates grants for two accounts and refuses the other mailbox’s handles', async () => {
    const mail = deps();
    const env = context();
    env.view.allowedAccounts = new Set(['home', 'work']);
    env.accessFor = (id) => ({
        ...env.access,
        allowMailSend: id === 'work',
        allowMailMark: id === 'home',
    });
    const tools = new MailTools(mail);
    const page = await tools.handle('list_mail', { account_id: 'work' }, env);
    const [row] = page?.threads as Array<{ thread_id: string }>;
    const mark = { thread_ids: [row.thread_id], read: true };
    await expect(
        tools.handle('set_mail_read', { ...mark, account_id: 'work' }, env),
    ).rejects.toMatchObject({ code: 'setting_disabled' });
    await expect(
        tools.handle('set_mail_read', { ...mark, account_id: 'home' }, env),
    ).rejects.toMatchObject({ code: 'not_found' });
    const draft = { kind: 'new', body: 'test', subject: 'test', to: ['a@example.test'] };
    await expect(
        tools.handle('prepare_mail', { ...draft, account_id: 'home' }, env),
    ).rejects.toMatchObject({ code: 'setting_disabled' });
    await expect(
        tools.handle('prepare_mail', { ...draft, account_id: 'unknown' }, env),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(mail.approve).not.toHaveBeenCalled();
    await tools.handle('prepare_mail', { ...draft, account_id: 'work' }, env);
    expect(mail.send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining(draft),
        'work',
        expect.any(Function),
    );
    expect(mail.updateItems).not.toHaveBeenCalled();
});

it('stops a pending flag change on a session rotation', async () => {
    const mail = deps();
    const env = context();
    const tools = new MailTools(mail);
    const page = await tools.handle('list_mail', {}, env);
    const [row] = page?.threads as Array<{ thread_id: string }>;
    vi.mocked(mail.approve).mockImplementationOnce(async () => {
        env.assertActive = () => {
            throw new Error('revoked');
        };
    });
    await expect(
        tools.handle('set_mail_flag', { thread_ids: [row.thread_id], flagged: false }, env),
    ).rejects.toThrow('revoked');
    expect(mail.updateItems).not.toHaveBeenCalled();
});

it.each([
    { subject: 'Header\nCc: user@example.test' },
    { body: '\u202Ehidden direction' },
    { body: ' '.repeat(3) },
    { subject: 'z'.repeat(256) },
    { to: ['invalid'] },
    {
        to: Array.from({ length: 100 }, (_, i) => `user${String(i)}@example.test`),
        cc: ['extra@example.test'],
    },
    { kind: 'forward', to: [] },
])('rejects invalid mail before confirmation (case %#)', async (patch) => {
    const mail = deps();
    const input = { kind: 'new', subject: 'Test', body: 'Hello', to: ['a@example.test'], ...patch };
    await expect(
        new MailTools(mail).handle('prepare_mail', input, context()),
    ).rejects.toMatchObject({ code: 'invalid_argument' });
    expect(mail.approve).not.toHaveBeenCalled();
    expect(mail.send).not.toHaveBeenCalled();
});

it('sends one copy per address and omits duplicates from Cc', async () => {
    const mail = deps();
    const input = {
        kind: 'new',
        subject: 'Test',
        body: 'Hello',
        to: ['A@example.test', 'a@example.test'],
        cc: ['a@example.test', 'b@example.test'],
    };
    await new MailTools(mail).handle('prepare_mail', input, context());
    expect(mail.send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ to: ['a@example.test'], cc: ['b@example.test'] }),
        undefined,
        expect.any(Function),
    );
});

it('does not expose a failed search response as a successful empty result', async () => {
    const { client, service, success } = mailbox();
    service.mockResolvedValueOnce(batch(success)).mockResolvedValueOnce(
        response({
            Body: {
                SearchResults: { ResponseClass: 'Error', ResponseCode: 'ErrorAccessDenied' },
            },
        }),
    );
    await expect(client.search({ text: 'example', from: [] }, 0, 10)).rejects.toMatchObject({
        kind: 'server',
    });
});
