import { describe, expect, it, vi } from 'vitest';

import { createMessageSoap } from '../src/main/owa/mail-send-soap';

import { fixture, message } from './mailSessionFixture';

async function listed() {
    const f = fixture();
    await f.session.inbox('owner-a', 0);
    return f;
}

describe('reply to everyone and forward', () => {
    const { id } = message;
    const replyAll = { kind: 'reply_all', replyToId: id, body: 'Ok' };
    const forward = { kind: 'forward', replyToId: id, to: ['a@example.com'], body: 'FYI' };

    it('replies to everyone with the original recipients in the confirmation', async () => {
        const f = await listed();
        await expect(f.session.send('owner-a', replyAll)).resolves.toEqual({ status: 'sent' });
        expect(f.confirm.mock.calls[0][1]).toMatchObject({
            kind: 'reply_all',
            to: [],
            subject: 'Re: Meeting',
            original: { recipients: ['you@example.com', 'team@example.com'] },
        });
        expect(createMessageSoap(vi.mocked(f.backend.sendMail).mock.calls[0][0])).toContain(
            '<t:ReplyAllToItem>',
        );
    });
    it('sends a letter written long after the original was listed', async () => {
        vi.useFakeTimers();
        const f = await listed();
        vi.advanceTimersByTime(6 * 60_000);
        for (const draft of [{ kind: 'reply', replyToId: id, body: 'Ok' }, replyAll, forward])
            // eslint-disable-next-line no-await-in-loop -- One send at a time.
            await expect(f.session.send('owner-a', draft)).resolves.toEqual({ status: 'sent' });
        vi.useRealTimers();
    });
    it('sends a reply to one’s own letter where that letter went', async () => {
        const f = fixture();
        f.backend.folders = vi.fn(async () => [
            { id: 'sentitems', exchangeId: 'sent-id', name: 'Sent', unread: 0 },
        ]);
        vi.mocked(f.backend.mailMessage).mockResolvedValue({
            ...message,
            parentFolderId: 'sent-id',
            from: { name: 'Me', address: 'me@example.com' },
            to: [{ name: 'Ivan', address: 'ivan@example.com' }],
        });
        await f.session.folders('owner-a');
        await f.session.inbox('owner-a', 0);
        await f.session.message('owner-a', id);
        await f.session.send('owner-a', { kind: 'reply', replyToId: id, body: 'Ok' });
        expect(f.confirm.mock.calls[0][1].to).toEqual(['ivan@example.com']);
    });
    it('refuses to reply to everyone when recipients are hidden', async () => {
        const f = await listed();
        f.source.incomplete = true;
        await expect(f.session.send('owner-a', replyAll)).rejects.toThrow('получателей');
        f.source.incomplete = false;
        f.source.recipients = [];
        await expect(f.session.send('owner-a', replyAll)).rejects.toThrow('получателей');
        expect(f.backend.sendMail).not.toHaveBeenCalled();
    });
    it('forwards with the new recipients and a Fw subject', async () => {
        const f = await listed();
        await f.session.send('owner-a', forward);
        expect(vi.mocked(f.backend.sendMail).mock.calls[0][0]).toMatchObject({
            kind: 'forward',
            to: ['a@example.com'],
            subject: 'Fw: Meeting',
            reference: { id, changeKey: 'fresh' },
        });
    });
    it('refuses to forward when the attachment list is incomplete', async () => {
        const f = await listed();
        f.source.filesIncomplete = true;
        await expect(f.session.send('owner-a', forward)).rejects.toThrow('вложения');
        expect(f.backend.sendMail).not.toHaveBeenCalled();
    });
    it('counts everyone a reply reaches against the hourly recipient limit', async () => {
        const f = await listed();
        f.source.recipients = Array.from({ length: 60 }, (_, index) => `p${index}@example.com`);
        await f.session.send('owner-a', replyAll);
        await expect(f.session.send('owner-a', replyAll)).rejects.toThrow('Too many recipients');
        expect(f.backend.sendMail).toHaveBeenCalledOnce();
    });
});
