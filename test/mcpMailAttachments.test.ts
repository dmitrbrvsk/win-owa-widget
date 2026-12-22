import { expect, it } from 'vitest';

import { batch, mailbox, response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

interface Message {
    message_id: string;
    attachments: Array<{ attachment_id: string; name: string }>;
    next_attachment_offset?: number;
}
const login = '<html><form name="auth_logon">Please sign in</form></html>';

it.each([true, false])(
    'refuses HTTP 200 OWA login pages as attachments, redirect = %s',
    async (redirect) => {
        const { client, send } = mailbox();
        const url = 'https://mail.example.test/owa/auth/logon.aspx';
        send.mockResolvedValueOnce({
            ...response(login),
            headers: { 'content-type': 'text/html; charset=utf-8' },
            ...(redirect && { url, redirects: [url] }),
        });

        const download = client.attachment('file');

        await expect(download).rejects.toMatchObject({ kind: 'auth' });
    },
);

it('keeps intentional HTML attachments containing an example logon form', async () => {
    const { client, send } = mailbox();
    send.mockResolvedValueOnce({
        ...response(login),
        headers: {
            'content-type': 'text/html',
            'content-disposition': 'attachment; filename=demo.html',
        },
    });

    const download = await client.attachment('file');

    expect(download.toString()).toBe(login);
});

it('reads 25 MiB and then another file over stdio with a single fetch per file', async () => {
    const { fake, call } = await setup();
    const file = Buffer.alloc(25 * 1024 * 1024, 31);
    file[150_000] = 45;
    file[file.length - 1] = 97;
    fake.message.Attachments[0].Size = file.length;
    const extra = Buffer.alloc(2 * 1024 * 1024, 63);
    fake.message.Attachments.push({
        ...fake.message.Attachments[0],
        AttachmentId: { Id: 'extra' },
        Size: extra.length,
    });
    fake.send.mockResolvedValueOnce(response(file)).mockResolvedValueOnce(response(extra));
    const [row] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const [message] = (await call('get_mail_thread', { thread_id: row.thread_id }))
        .messages as Message[];
    const id = message.attachments[0].attachment_id;
    const chunks: Buffer[] = [];
    let offset: unknown = 0;

    do {
        // eslint-disable-next-line no-await-in-loop -- Follow only the continuation returned by the preceding part.
        const part = await call('get_mail_attachment', { attachment_id: id, offset });
        chunks.push(Buffer.from(String(part.content_base64), 'base64'));
        offset = part.next_offset;
    } while (offset !== undefined && chunks.length < 180);

    expect(offset).toBeUndefined();
    expect(chunks.length).toBeGreaterThan(120);
    expect(Buffer.concat(chunks).equals(file)).toBe(true);
    const additional: Buffer[] = [];
    do {
        // eslint-disable-next-line no-await-in-loop -- Start a second file in the same rate window.
        const part = await call('get_mail_attachment', {
            attachment_id: message.attachments[1].attachment_id,
            offset,
        });
        additional.push(Buffer.from(String(part.content_base64), 'base64'));
        offset = part.next_offset;
    } while (offset !== undefined && additional.length < 20);
    expect(Buffer.concat(additional).equals(extra)).toBe(true);
    expect(fake.send).toHaveBeenCalledTimes(2);
    expect((await call('list_mail')).threads).toHaveLength(1);
}, 30_000);

it('fits 20 messages with 1000 long attachment names and continues the list by message', async () => {
    const { fake, call } = await setup();
    const [row] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const attachments = Array.from({ length: 50 }, (_, k) => ({
        ...fake.message.Attachments[0],
        Name: `${'отчет-за-неделю-'.repeat(7) + String(k)}.pdf`,
        AttachmentId: { Id: `attachment${String(k)}` },
        Size: 1024,
    }));
    const nodes = Array.from({ length: 20 }, (_, i) => ({
        Items: [
            {
                ...fake.message,
                ItemId: { Id: `msg${String(i)}` },
                Attachments: attachments,
            },
        ],
    }));
    fake.service
        .mockResolvedValueOnce(
            batch({
                ...fake.success,
                Conversation: {
                    ConversationNodes: nodes,
                    TotalConversationNodesCount: 20,
                },
            }),
        )
        .mockResolvedValueOnce(batch({ ...fake.success, Items: nodes[0].Items }));

    const thread = await call('get_mail_thread', { thread_id: row.thread_id, max_messages: 20 });
    const [first] = thread.messages as Message[];
    const rest = await call('get_mail_message', {
        message_id: first.message_id,
        attachment_offset: first.next_attachment_offset,
    });

    expect(thread.messages).toHaveLength(20);
    expect(first.attachments.length).toBeGreaterThan(0);
    expect(first.next_attachment_offset).toBe(first.attachments.length);
    expect(rest.next_attachment_offset).toBeUndefined();
    const all = [...first.attachments, ...(rest.attachments as Message['attachments'])];
    expect(all.map((a) => a.name)).toEqual(attachments.map((a) => a.Name));
    expect(new Set(all.map((a) => a.attachment_id)).size).toBe(50);
});

it('rejects a continuation beyond the last attachment of a message', async () => {
    const { call } = await setup();
    const [row] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const [message] = (await call('get_mail_thread', { thread_id: row.thread_id }))
        .messages as Message[];

    const result = await call(
        'get_mail_message',
        { message_id: message.message_id, attachment_offset: message.attachments.length },
        true,
    );

    expect(result.error_code).toBe('invalid_argument');
});

it('reserves the extra download budget for the exact continuation of the current file', async () => {
    const { call, fake, sdk } = await setup();
    const [row] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const [message] = (await call('get_mail_thread', { thread_id: row.thread_id }))
        .messages as Message[];
    const id = message.attachments[0].attachment_id;
    for (let i = 0; i < 117; i++) {
        // eslint-disable-next-line no-await-in-loop -- Fill the normal request window without hitting the concurrency limit.
        await sdk.exchange('tools/call', { name: 'get_status', arguments: {} });
    }
    const first = await call('get_mail_attachment', { attachment_id: id });

    const wrong = await sdk.exchange('tools/call', {
        name: 'get_mail_attachment',
        arguments: { attachment_id: id, offset: 1 },
    });
    const last = await call('get_mail_attachment', {
        attachment_id: id,
        offset: first.next_offset,
    });

    expect(wrong.result).toMatchObject({ isError: true });
    expect(JSON.stringify(wrong.result)).toContain('Retry the same attachment offset');
    expect(last.truncated).toBe(false);
    expect(fake.send).toHaveBeenCalledOnce();
});

it('rejects a shifted attachment list and accepts a fresh first page', async () => {
    const { fake, call } = await setup();
    const [thread] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const [original] = (await call('get_mail_thread', { thread_id: thread.thread_id }))
        .messages as Message[];
    const inline = {
        ...fake.message.Attachments[0],
        Name: 'logo',
        AttachmentId: { Id: 'new' },
        IsInline: true,
    };
    fake.message.Attachments.unshift(inline);

    const failure = await call(
        'get_mail_message',
        { message_id: original.message_id, attachment_offset: 1 },
        true,
    );
    const restart = await call('get_mail_message', { message_id: original.message_id });

    expect(failure.error_code).toBe('unavailable');
    expect(failure.message).toMatch(/Restart/);
    expect(restart.attachments).toMatchObject([{ name: 'logo' }, { name: 'отчёт.csv' }]);
});

it('downloads two interleaved files without re-fetching either file', async () => {
    const { fake, call } = await setup();
    const first = Buffer.alloc(310_000, 97);
    const second = Buffer.alloc(310_000, 98);
    const file = fake.message.Attachments[0];
    fake.message.Attachments = [
        { ...file, Size: first.length },
        { ...file, AttachmentId: { Id: 'second' }, Size: second.length },
    ];
    const [thread] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const [message] = (await call('get_mail_thread', { thread_id: thread.thread_id }))
        .messages as Message[];
    fake.send.mockResolvedValueOnce(response(first)).mockResolvedValueOnce(response(second));
    const buffers = [[], []] as Buffer[][];
    const offsets: unknown[] = [0, 0];

    for (let n = 0; n < 6; n++) {
        const i = n % 2;
        // eslint-disable-next-line no-await-in-loop -- Alternate continuations from the two unfinished downloads.
        const part = await call('get_mail_attachment', {
            attachment_id: message.attachments[i].attachment_id,
            offset: offsets[i],
        });
        offsets[i] = part.next_offset;
        buffers[i].push(Buffer.from(String(part.content_base64), 'base64'));
    }

    expect(fake.send).toHaveBeenCalledTimes(2);
    expect(offsets).toEqual([undefined, undefined]);
    expect(Buffer.concat(buffers[0]).equals(first)).toBe(true);
    expect(Buffer.concat(buffers[1]).equals(second)).toBe(true);
});
