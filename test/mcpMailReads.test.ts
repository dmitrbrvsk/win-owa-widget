import { describe, expect, it, vi } from 'vitest';

import { MailTools } from '../src/main/mcp/tools-mail';
import { mailSchemas } from '../src/mcp/mail-tool-schemas';

import { context, deps } from './mcpMailEnv';

async function setupMail() {
    const mail = deps();
    const tools = new MailTools(mail);
    const ctx = context();
    const call = (tool: string, args: Record<string, unknown> = {}) =>
        tools.handle(tool, args, ctx);
    const page = await mail.conversations('inbox', undefined, false, 10);
    const alice = { ...page.conversations[0], senderEmail: 'alice.smith@example.test' };
    const robot = { ...alice, id: 'bot', topic: 'Build', senderEmail: 'noreply@example.test' };
    const old = { ...alice, id: 'older', topic: 'Old', lastDelivery: '2025-03-01T10:00:00Z' };
    return { mail, call, ctx, alice, robot, old };
}

describe('mail filters and continuation', () => {
    it('applies since and only before returning results and preserves a page cursor', async () => {
        const { mail, call, alice, robot, old } = await setupMail();
        vi.mocked(mail.conversations).mockResolvedValue({
            conversations: [old, robot, alice],
            hasMore: true,
            nextCursor: 'raw-page',
        });
        const listed = await call('list_mail', { only: 'people', since: '2026-10-16' });
        expect(listed).toMatchObject({
            skipped_not_matching: 2,
            threads: [{ subject: 'Quarterly plan' }],
        });
        expect(listed?.next_cursor).not.toBe('raw-page');
        const next = await call('list_mail', {
            cursor: listed?.next_cursor,
            only: 'systems',
            limit: 3,
        });
        expect(next?.threads).toMatchObject([{ subject: 'Build' }]);
        expect(mail.conversations).toHaveBeenLastCalledWith(
            undefined,
            'raw-page',
            false,
            3,
            undefined,
        );
        await expect(call('list_mail', { since: '2026-02-31' })).rejects.toMatchObject({
            code: 'invalid_argument',
        });
    });

    it('compares inbox and sent times by conversation id and excludes already answered threads', async () => {
        const { mail, call, alice, robot } = await setupMail();
        const now = Date.now();
        const incoming = { ...alice, lastDelivery: new Date(now - 3000).toISOString() };
        const answered = { ...incoming, id: 'answered', topic: 'Answered' };
        const reopened = { ...incoming, id: 'reopened', topic: 'New question' };
        const sent = [
            { ...answered, lastDelivery: new Date(now - 1000).toISOString() },
            { ...reopened, lastDelivery: new Date(now - 5000).toISOString() },
        ];
        vi.mocked(mail.conversations).mockImplementation(async (folder) => ({
            conversations: folder === 'sentitems' ? sent : [incoming, answered, reopened, robot],
            hasMore: false,
        }));
        const expected = [{ subject: 'Quarterly plan' }, { subject: 'New question' }];
        expect((await call('get_mail_digest'))?.awaiting_reply).toMatchObject(expected);
        expect((await call('list_mail', { only: 'awaiting_reply' }))?.threads).toMatchObject(
            expected,
        );
        expect(mail.conversations).toHaveBeenCalledWith(
            'sentitems',
            undefined,
            false,
            50,
            undefined,
        );
    });

    it('does not infer an unanswered thread beyond sent history coverage', async () => {
        const { mail, call, alice, old } = await setupMail();
        vi.mocked(mail.conversations).mockImplementation(async (folder) => ({
            conversations: folder === 'sentitems' ? [alice] : [old],
            hasMore: true,
        }));
        expect((await call('list_mail', { only: 'awaiting_reply' }))?.threads).toEqual([]);
    });

    it('continues a filtered search at the raw offset in the same mailbox and session', async () => {
        const { call, mail, alice, robot, ctx } = await setupMail();
        const result = await mail.search({ text: '', from: [] }, 0, 2);
        vi.mocked(mail.search)
            .mockClear()
            .mockResolvedValueOnce({
                ...result,
                page: {
                    ...result.page,
                    conversations: [alice, robot],
                    rowCount: 2,
                    moreAvailable: true,
                },
            })
            .mockResolvedValueOnce(result);
        const first = await call('search_mail', { only: 'people', query: 'plan', limit: 2 });
        expect(first?.threads).toHaveLength(1);
        const cursor = first?.next_cursor;
        expect(cursor).toEqual(expect.any(String));
        expect(cursor).not.toBe(result.sessionId);
        await expect(
            call('search_mail', { cursor, query: 'something else' }),
        ).rejects.toMatchObject({ code: 'invalid_argument' });
        const second = await call('search_mail', { cursor, limit: 2 });
        expect(mail.search).toHaveBeenLastCalledWith(
            expect.objectContaining({ text: 'plan' }),
            2,
            2,
            undefined,
            result.sessionId,
        );
        expect(second?.more_available).toBe(false);
        expect(second).not.toHaveProperty('next_cursor');
        ctx.view.allowedAccounts = new Set(['other']);
        await expect(call('search_mail', { cursor, account_id: 'other' })).rejects.toMatchObject({
            code: 'not_found',
        });
        await expect(call('search_mail', { cursor: 'invalid' })).rejects.toMatchObject({
            code: 'not_found',
        });
        expect(mail.search).toHaveBeenCalledTimes(2);
    });

    it('reassembles a binary attachment across three chunks and checks each request', async () => {
        const { call, mail, ctx } = await setupMail();
        const data = Buffer.alloc(300_011, 0xab);
        data[150_000] = 0xcd;
        const thread = await mail.thread('c', 1);
        thread.messages[0].attachments = [
            {
                id: 'raw-id',
                name: 'test',
                contentType: 'application/octet-stream',
                size: data.length,
                isInline: false,
                isItemAttachment: false,
            },
        ];
        vi.mocked(mail.thread).mockResolvedValue(thread);
        vi.mocked(mail.attachment).mockResolvedValue(data);
        const listed = await call('list_mail');
        const [{ thread_id: threadId }] = listed?.threads as Array<{ thread_id: string }>;
        const opened = await call('get_mail_thread', { thread_id: threadId });
        const [message] = opened?.messages as Array<{
            attachments: Array<{ attachment_id: string }>;
        }>;
        const [{ attachment_id: attachmentId }] = message.attachments;
        const read = (offset?: unknown) =>
            call(
                'get_mail_attachment',
                mailSchemas.get_mail_attachment.parse({ attachment_id: attachmentId, offset }),
            );
        const first = await read();
        expect(first).toMatchObject({
            offset: 0,
            next_offset: 150_000,
            truncated: true,
            size: data.length,
        });
        ctx.access.allowMailAttachments = false;
        await expect(read(first?.next_offset)).rejects.toMatchObject({ code: 'setting_disabled' });
        ctx.access.allowMailAttachments = true;
        const second = await read(first?.next_offset);
        const last = await read(second?.next_offset);
        expect(last).toMatchObject({ offset: 300_000, truncated: false });
        expect(last).not.toHaveProperty('next_offset');
        const encoded = [first, second, last].map((c) => c?.content_base64).join('');
        expect(Buffer.from(encoded, 'base64').equals(data)).toBe(true);
        expect(mail.attachment).toHaveBeenCalledExactlyOnceWith('raw-id', undefined);
        await expect(read(data.length + 1)).rejects.toMatchObject({ code: 'invalid_argument' });
        expect(
            mailSchemas.get_mail_attachment.safeParse({ attachment_id: attachmentId, offset: -1 })
                .success,
        ).toBe(false);
    });
});
