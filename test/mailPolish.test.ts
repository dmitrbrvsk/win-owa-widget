import { afterEach, describe, expect, it, vi } from 'vitest';

import { conversation } from '../src/main/mail-browse';
import { LoadedMessages } from '../src/main/mail-loaded';
import { OwaError } from '../src/main/owa/errors';
import { messageOf } from '../src/main/owa/mail-parsers-core';
import { createMessageSoap } from '../src/main/owa/mail-send-soap';
import { replyDelivery } from '../src/shared/mail';

import { fixture, message } from './mailSessionFixture';

const { id } = message;
const reply = { kind: 'reply', replyToId: id, body: 'Ok' };

async function listed() {
    const f = fixture();
    await f.session.inbox('owner-a', 0);
    return f;
}

afterEach(() => vi.useRealTimers());

describe('subjects of answers', () => {
    it.each([
        ['RE: Meeting', 'RE: Meeting'],
        ['Meeting', 'Re: Meeting'],
        ['', 'Re:'],
    ])('answers «%s» as «%s»', (subject, answered) => {
        expect(replyDelivery({ ...message, subject }, 'Ok').subject).toBe(answered);
    });
    it('does not prefix a forwarded subject twice', async () => {
        const f = await listed();
        f.source.subject = 'Fwd: Meeting';
        await f.session.send('owner-a', {
            kind: 'forward',
            replyToId: id,
            to: ['a@example.com'],
            body: 'FYI',
        });
        expect(f.confirm.mock.calls[0][1].subject).toBe('Fwd: Meeting');
    });
});

describe('a forward without a comment', () => {
    it('is sent, and a reply without text is still refused', async () => {
        const f = await listed();
        const forward = { kind: 'forward', replyToId: id, to: ['a@example.com'], body: '' };
        await expect(f.session.send('owner-a', forward)).resolves.toEqual({ status: 'sent' });
        const soap = createMessageSoap(vi.mocked(f.backend.sendMail).mock.calls[0][0]);
        expect(soap).not.toContain('NewBodyContent');
        await expect(f.session.send('owner-a', { ...reply, body: '' })).rejects.toThrow(
            'Invalid message body',
        );
    });
});

describe('the hourly limit of sends', () => {
    it('counts confirmed letters only', async () => {
        const f = await listed();
        f.confirm.mockResolvedValue(false);
        for (let i = 0; i < 25; i += 1)
            // eslint-disable-next-line no-await-in-loop -- One send at a time.
            await f.session.send('owner-a', reply);
        f.confirm.mockResolvedValue(true);
        await expect(f.session.send('owner-a', reply)).resolves.toEqual({ status: 'sent' });
    });
    it('stops after twenty letters', async () => {
        const f = await listed();
        for (let i = 0; i < 20; i += 1)
            // eslint-disable-next-line no-await-in-loop -- One send at a time.
            await f.session.send('owner-a', reply);
        await expect(f.session.send('owner-a', reply)).rejects.toThrow('Too many messages');
        expect(f.backend.sendMail).toHaveBeenCalledTimes(20);
    });
});

it('takes a move back again after an undo that never left', async () => {
    const f = await listed();
    f.backend.folders = vi.fn(async () => [
        { id: 'deleteditems', name: 'Deleted', unread: 0 },
        { id: 'inbox', name: 'Inbox', unread: 0 },
    ]);
    vi.mocked(f.backend.mailMessage).mockResolvedValue({ ...message, parentFolderId: 'inbox' });
    const change = vi.fn(async () => [{ id: 'moved' }]);
    f.backend.change = change;
    await f.session.folders('owner-a');
    await f.session.message('owner-a', id);
    const moved = await f.session.change('owner-a', [id], 'move', 'deleteditems');
    const { undo } = moved as { undo: string };
    change.mockRejectedValueOnce(new OwaError('auth', 'Rejected'));
    await expect(f.session.undo('owner-a', undo)).rejects.toThrow('Rejected');
    await expect(f.session.undo('owner-a', undo)).resolves.toEqual({ status: 'changed' });
});

it('tells the window that Exchange left some recipients out', async () => {
    const item = messageOf({
        ItemId: { Id: 'crowd', ChangeKey: 'key' },
        RecipientCounts: { ToRecipients: 25 },
    });
    const client = {
        thread: async () => ({ messages: [item], incomplete: false, totalMessageCount: 1 }),
    } as unknown as Parameters<typeof conversation>[0];
    const thread = await conversation(client, 'crowd', false);
    expect(thread.messages[0].recipientsIncomplete).toBe(true);
});

describe('a long list', () => {
    const many = Array.from({ length: 600 }, (_, index) => ({ ...message, id: `m${index}` }));
    it('still opens its first conversation', async () => {
        const f = fixture();
        f.backend.list = vi.fn(async () => ({ messages: many }));
        f.backend.thread = vi.fn(async () => ({ messages: [] }));
        await f.session.list('owner-a', 'inbox', '');
        await expect(f.session.thread('owner-a', 'm0')).resolves.toEqual({ messages: [] });
    });
    it('still knows its first message', () => {
        const loaded = new LoadedMessages();
        for (const item of many) loaded.remember(item.id);
        expect(() => loaded.require('m0')).not.toThrow();
    });
});

it.each([
    [20, undefined],
    [21, true],
])('says whether %i messages of a conversation are more than are read', async (total, older) => {
    const thread = async () => ({ messages: [], incomplete: false, totalMessageCount: total });
    const client = { thread } as unknown as Parameters<typeof conversation>[0];
    expect((await conversation(client, 'long', false)).hasOlder).toBe(older);
});

describe('the EWS inbox read again', () => {
    it('keeps the open message usable', async () => {
        const f = fixture();
        f.backend.change = vi.fn(async (refs) => refs);
        await f.session.inbox('owner-a', 0);
        await f.session.message('owner-a', message.id);
        await f.session.inbox('owner-a', 0);
        await expect(f.session.change('owner-a', [message.id], 'flag')).resolves.toEqual({
            status: 'changed',
        });
    });
    it('lists an expired message anew', () => {
        vi.useFakeTimers();
        const loaded = new LoadedMessages();
        loaded.list('one');
        vi.advanceTimersByTime(300_000);
        loaded.list('one');
        expect(() => loaded.require('one')).not.toThrow();
        vi.useRealTimers();
    });
});
