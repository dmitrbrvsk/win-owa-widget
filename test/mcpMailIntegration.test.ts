import { expect, it, vi } from 'vitest';

import { type CalendarService } from '../src/main/calendar-service';
import { mailSchemas } from '../src/mcp/mail-tool-schemas';
import { NO_MCP_CAPABILITIES } from '../src/shared/mcp';

import { event } from './mcpCatalogFixtures';
import { setup } from './mcpMailSession';

type Tool = keyof typeof mailSchemas;

async function briefing({ ctx, sdk }: Awaited<ReturnType<typeof setup>>) {
    ctx.view.events = [
        event({
            title: 'Planning',
            start: new Date(Date.now() - 60_000).toISOString(),
            end: new Date(Date.now() + 3_600_000).toISOString(),
        }),
    ];
    const found = await sdk.exchange('tools/call', {
        name: 'search_meeting_context',
        arguments: { query: 'planning' },
    });
    const result = await sdk.exchange('tools/call', {
        name: 'get_morning_briefing',
        arguments: {},
    });
    const { meetings } = (
        result.result as { structuredContent: { meetings: Array<{ event_id: string }> } }
    ).structuredContent;
    expect(found.result).toMatchObject({
        structuredContent: { matches: [{ event_id: meetings[0].event_id, source: 'title' }] },
    });
    return meetings[0].event_id;
}

it('runs all mail tools over SDK stdio and the loopback bridge against fake Exchange', async () => {
    const session = await setup();
    const { call, fake, called, confirm } = session;
    const eventId = await briefing(session);
    expect(await call('prepare_meeting', { event_id: eventId })).toMatchObject({
        threads: [{ messages: [{ excerpt: 'Итог & план' }] }],
    });
    expect(fake.service.mock.calls.filter(([name]) => name === 'EndSearchSession')).toHaveLength(1);
    expect(await call('find_commitments')).toMatchObject({ candidates: [] });
    const folderPage = await call('list_mail_folders');
    const folders = folderPage.folders as Array<{ folder_id: string; parent_id?: string }>;
    const inbox = await call('list_mail', { folder: folders[0].folder_id, unread_only: true });
    const [{ thread_id: threadId }] = inbox.threads as Array<{ thread_id: string }>;
    const results = await call('search_mail', { query: 'план', has_attachments: true });
    expect(results.suggested_filters).toHaveLength(3);
    const digest = await call('get_mail_digest');
    expect(digest.awaiting_reply).toHaveLength(1);
    const thread = await call('get_mail_thread', { thread_id: threadId });
    const [{ message_id: messageId }] = thread.messages as Array<{ message_id: string }>;
    const mail = await call('get_mail_message', { message_id: messageId });
    expect(mail.text).toBe('Итог & план');
    const [{ attachment_id: attachmentId }] = mail.attachments as Array<{ attachment_id: string }>;
    const part = await call('get_mail_attachment', { attachment_id: attachmentId });
    const rest = await call('get_mail_attachment', {
        attachment_id: attachmentId,
        offset: part.next_offset,
    });
    expect(
        Buffer.from(String(part.content_base64) + String(rest.content_base64), 'base64').equals(
            fake.file,
        ),
    ).toBe(true);
    expect(fake.send).toHaveBeenCalledTimes(2);
    expect(confirm).not.toHaveBeenCalled();
    const ids = { thread_ids: [threadId] };
    expect(await call('set_mail_read', { ...ids, read: true })).toMatchObject({ updated: 1 });
    expect(await call('set_mail_flag', { ...ids, flagged: true })).toMatchObject({ updated: 1 });
    expect(
        await call('prepare_mail', { kind: 'reply', message_id: messageId, body: 'Спасибо!' }),
    ).toMatchObject({ sent: true });
    expect(fake.ewsSend.mock.calls[0][0]).toContain(
        '<t:ReferenceItemId Id="private-item" ChangeKey="private-new"',
    );
    expect(await call('move_mail', { ...ids, folder: folders[1].folder_id })).toMatchObject({
        moved: 1,
        failed: 0,
    });
    expect(confirm).toHaveBeenCalledTimes(4);
    expect(confirm.mock.calls.at(-1)?.[0].detail).toContain('Reports');
    expect([...called].toSorted()).toEqual(Object.keys(mailSchemas).toSorted());
    expect(mail.from).toMatchObject({ email: 'alice@example.test' });
    expect(folders[1].parent_id).toBe(folders[0].folder_id);
});

it('refuses every tool without its permission before any Exchange call or dialog', async () => {
    const session = await setup();
    const { call, fake, ctx, confirm } = session;
    const eventId = await briefing(session);
    Object.assign(ctx.access, NO_MCP_CAPABILITIES);
    const args: Record<Tool, Record<string, unknown>> = {
        prepare_meeting: { event_id: eventId },
        find_commitments: {},
        list_mail_folders: {},
        list_mail: {},
        search_mail: {},
        get_mail_digest: {},
        get_mail_thread: { thread_id: 'x' },
        get_mail_message: { message_id: 'x' },
        get_mail_attachment: { attachment_id: 'x' },
        prepare_mail: { kind: 'new', to: ['a@example.test'], subject: 'x', body: 'hi' },
        set_mail_read: { thread_ids: ['x'], read: true },
        set_mail_flag: { thread_ids: ['x'], flagged: true },
        move_mail: { thread_ids: ['x'], folder: 'archive' },
    };
    for (const name of Object.keys(args) as Tool[]) {
        // eslint-disable-next-line no-await-in-loop -- One outstanding stdio request per test session.
        expect(await call(name, args[name], true)).toMatchObject({
            error_code: 'setting_disabled',
        });
    }
    expect(fake.service).not.toHaveBeenCalled();
    expect(fake.send).not.toHaveBeenCalled();
    expect(fake.ewsSend).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
});

it('accepts a 20,000 character international draft over the real bridge', async () => {
    const { call, fake } = await setup();
    const body = '漢'.repeat(20_000);
    expect(
        await call('prepare_mail', {
            kind: 'new',
            to: ['alice@example.test'],
            body,
            subject: 'Привет',
        }),
    ).toMatchObject({ sent: true });
    expect(fake.ewsSend.mock.calls[0][0]).toContain(body);
});

it('does not send after the local connection closes during confirmation', async () => {
    const { bridge, confirm, call, fake } = await setup();
    confirm.mockImplementationOnce(async () => {
        bridge.close();
        return true;
    });
    await call(
        'prepare_mail',
        { kind: 'new', to: ['alice@example.test'], subject: 'x', body: 'hello' },
        true,
    );
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(fake.ewsSend).not.toHaveBeenCalled();
});

it.each([
    ['reply_all', 'ReplyAllToItem'],
    ['forward', 'ForwardItem'],
])('shows original context and submits %s once', async (kind, element) => {
    const { call, fake, confirm } = await setup();
    const listed = await call('list_mail');
    const [row] = listed.threads as Array<{ thread_id: string }>;
    const thread = await call('get_mail_thread', { thread_id: row.thread_id });
    const [message] = thread.messages as Array<{ message_id: string }>;
    const to = kind === 'forward' ? ['friend@example.test'] : [];
    const args = { kind, to, message_id: message.message_id, body: 'Спасибо <&>' };
    await call('prepare_mail', args);
    const dialog = confirm.mock.calls[0][0];
    expect(dialog.detail).toContain('alice@example.test');
    expect(dialog.detail).toContain('Сверка отчёта');
    expect(dialog.detail).toContain(
        kind === 'forward' ? 'friend@example.test' : 'bob@example.test',
    );
    expect(dialog.detail).not.toContain('hidden@example.test');
    expect(fake.ewsSend).toHaveBeenCalledTimes(1);
    const [xml] = fake.ewsSend.mock.calls[0];
    expect(xml).toContain(`<t:${element}>`);
    expect(xml).toContain('Спасибо &lt;&amp;&gt;');
    expect(xml).toContain('ReferenceItemId Id="private-item"');
});

it('blocks invalid tool arguments before touching the fake mailbox', async () => {
    const { sdk, fake, confirm } = await setup();
    const invalid = [
        ['prepare_mail', { kind: 'new', body: 'a'.repeat(20_001) }],
        ['prepare_mail', { kind: 'new', body: 'ok', bcc: ['x@example.test'] }],
        ['move_mail', { thread_ids: Array.from({ length: 51 }, () => 'id'), folder: 'archive' }],
        ['get_mail_attachment', { attachment_id: 'x', offset: -1 }],
        ['list_mail', { limit: 51 }],
        ['get_mail_thread', { thread_id: 'x', max_messages: 21 }],
    ];
    for (const [name, args] of invalid) {
        // eslint-disable-next-line no-await-in-loop -- SDK exchanges are deliberately sequential.
        const result = await sdk.exchange('tools/call', { name, arguments: args });
        expect(JSON.stringify(result)).toMatch(/error|isError/);
    }
    expect(fake.service).not.toHaveBeenCalled();
    expect(fake.send).not.toHaveBeenCalled();
    expect(fake.ewsSend).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
});

it('blocks mail preparation if privacy is enabled while Exchange searches', async () => {
    const session = await setup();
    const eventId = await briefing(session);
    const { fake, ctx, call } = session;
    const search = fake.client.search.bind(fake.client);
    vi.spyOn(fake.client, 'search').mockImplementation(async (...args) => {
        const result = await search(...args);
        ctx.view = { ...ctx.view, privacyMode: true };
        return result;
    });
    const read = vi.spyOn(fake.client, 'thread');
    expect(await call('prepare_meeting', { event_id: eventId }, true)).toMatchObject({
        error_code: 'unavailable',
    });
    expect(read).not.toHaveBeenCalled();
    expect(await call('find_commitments')).toMatchObject({ candidates: [] });
});

it('drops description hits if privacy changes during a calendar read', async () => {
    const details = vi.fn();
    const session = await setup({ details } as unknown as CalendarService);
    await briefing(session);
    const { ctx, sdk } = session;
    ctx.access.allowDetails = true;
    details.mockImplementation(async () => {
        ctx.view = { ...ctx.view, privacyMode: true };
        return { attendees: [], bodyText: 'Sensitive API notes' };
    });
    const result = await sdk.exchange('tools/call', {
        name: 'search_meeting_context',
        arguments: { query: 'API' },
    });
    expect(JSON.stringify(result)).not.toContain('Sensitive');
    expect(result.result).toMatchObject({
        isError: true,
        structuredContent: { error_code: 'unavailable' },
    });
});
