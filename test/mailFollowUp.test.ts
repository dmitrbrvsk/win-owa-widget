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
