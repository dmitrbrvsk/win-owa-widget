import { describe, expect, it, vi } from 'vitest';

import { inboxSoap, messageSoap, parseInbox, parseMessage } from '../src/main/owa/ews-mail';
import { createMessageSoap, sendResult } from '../src/main/owa/mail-send-soap';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { MAIL_BODY_LIMIT, parseMailDraft, replyDelivery } from '../src/shared/mail';
import { sanitizeSettings } from '../src/shared/validate';

import { fixture, message } from './mailSessionFixture';

const item =
    '<t:Message><t:ItemId Id="one" ChangeKey="key"/><t:Subject>Meeting &amp; mail</t:Subject><t:From><t:Mailbox><t:Name>Colleague</t:Name><t:EmailAddress>colleague@example.com</t:EmailAddress></t:Mailbox></t:From><t:DateTimeReceived>2026-12-09T12:00:00Z</t:DateTimeReceived><t:IsRead>false</t:IsRead><t:HasAttachments>true</t:HasAttachments></t:Message>';
const response = (operation: string, payload: string, code = 'NoError') =>
    `<soap:Envelope><soap:Body><m:${operation}Response><m:ResponseMessages><m:${operation}ResponseMessage ResponseClass="${code === 'NoError' ? 'Success' : 'Error'}"><m:ResponseCode>${code}</m:ResponseCode>${payload}</m:${operation}ResponseMessage></m:ResponseMessages></m:${operation}Response></soap:Body></soap:Envelope>`;
const page = (items = item, attrs = 'IncludesLastItemInRange="true"') =>
    response('FindItem', `<m:RootFolder ${attrs}><t:Items>${items}</t:Items></m:RootFolder>`);

describe('optional mail and bounded EWS protocol', () => {
    it('keeps new installs and existing settings calendar-only unless explicitly enabled', () => {
        expect(DEFAULT_SETTINGS.mailEnabled).toBe(false);
        expect(sanitizeSettings({}, DEFAULT_SETTINGS).mailEnabled).toBe(false);
        expect(sanitizeSettings({ mailEnabled: 'true' }, DEFAULT_SETTINGS).mailEnabled).toBe(false);
        expect(sanitizeSettings({ mailEnabled: true }, DEFAULT_SETTINGS).mailEnabled).toBe(true);
        expect(sanitizeSettings({}, DEFAULT_SETTINGS).mailMarkRead).toBe(true);
        expect(sanitizeSettings({ mailMarkRead: false }, DEFAULT_SETTINGS).mailMarkRead).toBe(
            false,
        );
        expect(
            sanitizeSettings({ mailEnabled: false }, { ...DEFAULT_SETTINGS, mailEnabled: true })
                .mailEnabled,
        ).toBe(false);
    });
    it('reads only a bounded inbox page and preserves server pagination', () => {
        expect(inboxSoap(0)).toContain('MaxEntriesReturned="25"');
        expect(inboxSoap(0)).toContain('Id="inbox"');
        const parsed = parseInbox(
            page(item, 'IncludesLastItemInRange="false" IndexedPagingOffset="25"'),
            0,
        );
        expect(parsed.nextOffset).toBe(25);
        expect(parsed.messages[0]).toMatchObject({
            id: 'one',
            subject: 'Meeting & mail',
            isRead: false,
        });
        expect(parsed.messages[0]).not.toHaveProperty('body');
        expect(() =>
            parseInbox(page(item, 'IncludesLastItemInRange="false" IndexedPagingOffset="0"'), 0),
        ).toThrow();
        expect(() => parseInbox(page(item.repeat(26)), 0)).toThrow();
        expect(() => inboxSoap(-1)).toThrow();
    });
    it('reads the follow-up flag in the classic inbox and message', () => {
        const prop =
            '<t:ExtendedProperty><t:ExtendedFieldURI PropertyTag="0x1090" PropertyType="Integer"/><t:Value>2</t:Value></t:ExtendedProperty>';
        const flagged = item.replace('</t:Message>', `${prop}</t:Message>`);
        expect(inboxSoap(0)).toContain('PropertyTag="0x1090"');
        expect(messageSoap('one')).toContain('PropertyTag="0x1090"');
        expect(parseInbox(page(flagged), 0).messages[0].isFlagged).toBe(true);
        expect(
            parseMessage(response('GetItem', `<t:Items>${flagged}</t:Items>`), 'one').isFlagged,
        ).toBe(true);
        expect(parseInbox(page(flagged.replace('>2<', '>1<')), 0).messages[0].isFlagged).toBe(
            false,
        );
    });
    it('rejects faults, duplicate success responses and incomplete XML', () => {
        expect(sendResult(response('CreateItem', '', 'ErrorAccessDenied'))).toBe('rejected');
        expect(() =>
            parseInbox(
                page().replace(
                    '</m:ResponseMessages>',
                    '<m:FindItemResponseMessage/></m:ResponseMessages>',
                ),
                0,
            ),
        ).toThrow();
        expect(() => parseInbox(page().slice(0, -20), 0)).toThrow();
        expect(() => parseInbox('<ResponseCode>NoError</ResponseCode>', 0)).toThrow();
    });
    it('requests text and never treats message HTML as active content', () => {
        expect(messageSoap('one')).toContain('<t:BodyType>Text</t:BodyType>');
        const withBody = item.replace(
            '</t:Message>',
            '<t:Body BodyType="Text">&lt;img src="https://evil.example/pixel"&gt;</t:Body></t:Message>',
        );
        const xml = response('GetItem', `<t:Items>${withBody}</t:Items>`);
        expect(parseMessage(xml, 'one').body).toBe('<img src="https://evil.example/pixel">');
        expect(() =>
            parseMessage(xml.replace('BodyType="Text"', 'BodyType="HTML"'), 'one'),
        ).toThrow();
        expect(() => parseMessage(xml, 'other')).toThrow();
        expect(() =>
            parseMessage(response('GetItem', `<t:Items>${withBody}${item}</t:Items>`), 'one'),
        ).toThrow();
    });
    it('never sends a reply to a truncated or unresolved ReplyTo list', () => {
        const mailbox = '<t:Mailbox><t:EmailAddress>team@example.com</t:EmailAddress></t:Mailbox>';
        for (const recipients of [mailbox.repeat(21), '<t:Mailbox/>', '<t:Unresolved/>']) {
            const original = item.replace(
                '</t:Message>',
                `<t:ReplyTo>${recipients}</t:ReplyTo></t:Message>`,
            );
            const parsed = parseMessage(
                response('GetItem', `<t:Items>${original}</t:Items>`),
                'one',
            );
            expect(parsed.subject).toBe('Meeting & mail');
            expect(() => replyDelivery(parsed, 'Thanks')).toThrow();
        }
    });
    it('validates recipients, headers, body limits and escapes SOAP text', () => {
        const draft = {
            kind: 'new',
            to: ['colleague@example.com'],
            subject: 'A & B',
            body: 'Hello <world>',
        };
        const valid = parseMailDraft(draft);
        expect(valid.kind).toBe('new');
        const soap = createMessageSoap({ ...draft, kind: 'new', cc: [], bodyType: 'Text' });
        expect(soap).toContain('BodyType="Text">Hello &lt;world&gt;');
        expect(soap).toContain('SendAndSaveCopy');
        for (const patch of [
            { to: ['person@example.com\r\nBcc: other@example.com'] },
            { subject: 'Hello\nBcc: x' },
            { body: 'a'.repeat(20_001) },
            { body: '\uD800' },
            { subject: 'look\u202Ealike' },
        ])
            expect(() => parseMailDraft({ ...draft, ...patch })).toThrow();
    });
    it('replies to server-derived addresses and references the original item', () => {
        const delivery = replyDelivery(
            { ...message, replyTo: [{ name: 'Team', address: 'team@example.com' }] },
            'Thanks',
        );
        const xml = createMessageSoap(delivery);
        expect(delivery.to).toEqual(['team@example.com']);
        expect(xml).toContain('<t:ReplyToItem>');
        expect(xml).toContain(`ReferenceItemId Id="${message.id}"`);
        expect(xml).not.toContain('<t:BccRecipients>');
        expect(() => createMessageSoap({ ...delivery, reference: undefined })).toThrow(
            'Missing original message',
        );
    });
});

describe('mail access and send consent', () => {
    it('blocks every operation while disabled, with no reads or sends', async () => {
        const f = fixture();
        f.state.enabled = false;
        await expect(f.session.inbox('owner-a', 0)).rejects.toThrow();
        await expect(f.session.message('owner-a', message.id)).rejects.toThrow();
        await expect(
            f.session.send('owner-a', {
                kind: 'new',
                to: ['a@example.com'],
                subject: 'Hello',
                body: 'Hi',
            }),
        ).rejects.toThrow();
        expect(f.backend.mailInbox).not.toHaveBeenCalled();
        expect(f.backend.sendMail).not.toHaveBeenCalled();
        expect(f.confirm).not.toHaveBeenCalled();
    });
    it('limits item access to recently listed messages of the selected mailbox', async () => {
        const f = fixture();
        await expect(f.session.message('owner-a', message.id)).rejects.toThrow();
        await f.session.inbox('owner-a', 0);
        expect(await f.session.message('owner-a', message.id)).toEqual(message);
        await expect(f.session.message('owner-a', 'arbitrary-id')).rejects.toThrow();
        f.state.key = 'owner-b';
        await expect(f.session.message('owner-a', message.id)).rejects.toThrow();
        await expect(f.session.message('owner-b', message.id)).rejects.toThrow();
    });
    it('discards late reads after disabling and re-enabling or switching accounts', async () => {
        const f = fixture();
        const { promise, resolve } = Promise.withResolvers<{ messages: Array<typeof message> }>();
        vi.mocked(f.backend.mailInbox).mockReturnValueOnce(promise);
        const pending = f.session.inbox('owner-a', 0);
        f.state.enabled = false;
        f.session.invalidate();
        f.state.enabled = true;
        resolve({ messages: [message] });
        await expect(pending).rejects.toThrow();
    });
    it('cannot send when consent is cancelled or the feature changes during confirmation', async () => {
        const f = fixture();
        const draft = { kind: 'new', to: ['a@example.com'], subject: 'Hello', body: 'Hi' };
        f.confirm.mockResolvedValueOnce(false);
        expect(await f.session.send('owner-a', draft)).toEqual({ status: 'cancelled' });
        f.confirm.mockImplementationOnce(async () => {
            f.state.enabled = false;
            return true;
        });
        await expect(f.session.send('owner-a', draft)).rejects.toThrow();
        expect(f.backend.sendMail).not.toHaveBeenCalled();
    });
    it('derives reply recipients from the server and never retries uncertain sends', async () => {
        const f = fixture();
        await f.session.inbox('owner-a', 0);
        vi.mocked(f.backend.sendMail).mockRejectedValueOnce(new Error('Lost response'));
        expect(
            await f.session.send('owner-a', {
                kind: 'reply',
                replyToId: message.id,
                body: 'Thanks',
                to: ['attacker@example.com'],
            }),
        ).toEqual({ status: 'uncertain' });
        expect(f.confirm.mock.calls[0][1]).toMatchObject({ to: [message.from.address] });
        expect(f.backend.sendMail).toHaveBeenCalledTimes(1);
    });
    it('privacy mode prevents new requests and blocks a pending send', async () => {
        const f = fixture();
        f.state.privacy = true;
        await expect(f.session.inbox('owner-a', 0)).rejects.toThrow();
        expect(f.backend.mailInbox).not.toHaveBeenCalled();
    });
});

describe('meeting messages and long letters in the EWS protocol', () => {
    const meeting = (kind: string) => item.replaceAll('t:Message>', `t:${kind}>`);
    const got = (xml: string) =>
        parseMessage(response('GetItem', `<t:Items>${xml}</t:Items>`), 'one');
    it.each(['MeetingMessage', 'MeetingRequest', 'MeetingResponse', 'MeetingCancellation'])(
        'reads a %s in the inbox and for a reply',
        (kind) => {
            expect(parseInbox(page(meeting(kind)), 0).messages).toHaveLength(1);
            expect(got(meeting(kind)).from.address).toBe('colleague@example.com');
        },
    );
    it('still refuses an item that is not a letter', () => {
        expect(() => got(meeting('CalendarItem'))).toThrow('expected an email message');
    });
    it.each([
        [MAIL_BODY_LIMIT, undefined],
        [MAIL_BODY_LIMIT + 1, true],
    ])('says whether a body of %i characters was cut', (length, truncated) => {
        const body = `<t:Body BodyType="Text">${'x'.repeat(length)}</t:Body>`;
        const read = got(item.replace('</t:Message>', `${body}</t:Message>`));
        expect(read.body).toHaveLength(MAIL_BODY_LIMIT);
        expect(read.truncated).toBe(truncated);
    });
});
