import { describe, expect, it, vi } from 'vitest';

import { parseMessage } from '../src/main/owa/ews-mail';
import { createMessageSoap } from '../src/main/owa/mail-send-soap';
import { parseMailDraft } from '../src/shared/mail';

import { fixture, message } from './mailSessionFixture';

const people = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, index) => `${prefix}${index}@example.com`);
const to = ['a@example.com'];
const cc = ['b@example.com'];

describe('letters with a copy', () => {
    it.each([
        ['new letter', { kind: 'new', to, cc, subject: 'Hello', body: 'Hi' }],
        ['forward', { kind: 'forward', replyToId: message.id, to, cc, body: 'FYI' }],
    ])('sends the copy of a %s after showing it', async (_name, draft) => {
        const f = fixture();
        await f.session.inbox('owner-a', 0);
        await f.session.send('owner-a', draft);
        expect(f.confirm.mock.calls[0][1].cc).toEqual(cc);
        expect(createMessageSoap(vi.mocked(f.backend.sendMail).mock.calls[0][0])).toContain(
            '<t:CcRecipients><t:Mailbox><t:EmailAddress>b@example.com</t:EmailAddress>',
        );
    });
    it('keeps twenty addresses for both fields together', () => {
        const draft = { kind: 'new', subject: 'Hello', body: 'Hi', to: people('a', 11) };
        expect(() => parseMailDraft({ ...draft, cc: people('b', 9) })).not.toThrow();
        expect(() => parseMailDraft({ ...draft, cc: people('b', 10) })).toThrow();
    });
    it('counts copies against the hourly recipient limit', async () => {
        const f = fixture();
        const draft = {
            kind: 'new',
            subject: 'Hello',
            body: 'Hi',
            to: people('a', 10),
            cc: people('b', 10),
        };
        for (let i = 0; i < 5; i += 1)
            // eslint-disable-next-line no-await-in-loop -- One send at a time.
            await f.session.send('owner-a', draft);
        await expect(f.session.send('owner-a', draft)).rejects.toThrow('Too many recipients');
    });
});

it.each([
    [20, undefined],
    [21, true],
])('says whether a single message lists all of %i recipients', (count, incomplete) => {
    const mailbox = '<t:Mailbox><t:EmailAddress>team@example.com</t:EmailAddress></t:Mailbox>';
    const xml = `<soap:Envelope><soap:Body><m:GetItemResponse><m:ResponseMessages><m:GetItemResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode><m:Items><t:Message><t:ItemId Id="one" ChangeKey="key"/><t:CcRecipients>${mailbox.repeat(count)}</t:CcRecipients></t:Message></m:Items></m:GetItemResponseMessage></m:ResponseMessages></m:GetItemResponse></soap:Body></soap:Envelope>`;
    expect(parseMessage(xml, 'one').recipientsIncomplete).toBe(incomplete);
});
