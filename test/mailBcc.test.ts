import { expect, it } from 'vitest';

import { type MailBackend } from '../src/main/mail-backend';
import { mailDialogs } from '../src/main/mail-confirm';
import { addresseeCount, composeMail } from '../src/main/mail-follow-up';
import { createMessageSoap } from '../src/main/owa/mail-send-soap';
import { parseMailDraft } from '../src/shared/mail';
import { addRecipients, finishRecipients, NO_RECIPIENTS } from '../src/shared/mail-recipient-input';

const typed = {
    kind: 'new',
    to: ['a@x.com'],
    cc: ['b@x.com'],
    bcc: ['A@x.com', 'c@x.com'],
    subject: 'Hi',
    body: 'Text',
};
const hidden = { ...typed, kind: 'new' as const, bcc: ['c@x.com'] };

it('keeps in a hidden copy only those not named in the open', () => {
    expect(parseMailDraft(typed)).toEqual(hidden);
});

it('counts a hidden copy toward the limit of one letter', () => {
    const many = Array.from({ length: 19 }, (_, i) => `p${i}@x.com`);

    expect(() => parseMailDraft({ ...typed, bcc: many })).toThrow('recipient count');
});

it('keeps an address in one box only', () => {
    const value = { ...NO_RECIPIENTS, to: ['a@x.com'], cc: ['b@x.com'] };

    expect(addRecipients(value, 'bcc', ['a@x.com'])).toMatchObject({
        to: [],
        cc: ['b@x.com'],
        bcc: ['a@x.com'],
    });
    expect(finishRecipients({ ...value, bccDraft: 'B@x.com c@x.com' })).toEqual({
        to: ['a@x.com'],
        cc: ['b@x.com'],
        bcc: ['c@x.com'],
    });
});

it('shows a hidden copy before sending and counts its people', async () => {
    const mail = await composeMail({} as MailBackend, hidden, false);

    expect(mailDialogs(mail, true, 'me')[0].detail).toContain('Bcc: c@x.com');
    expect(addresseeCount(mail)).toBe(3);
});

it('tells Exchange the hidden copy after the open one', () => {
    const xml = createMessageSoap(hidden);

    expect(xml).toMatch(/<\/t:CcRecipients><t:BccRecipients>.*c@x\.com/);
});

it('keeps the hidden copy of a forward', async () => {
    const source = { ref: { id: 'one' }, subject: 'S', files: [] };
    const backend = { original: async () => source } as unknown as MailBackend;

    const mail = await composeMail(
        backend,
        { kind: 'forward', replyToId: 'one', to: ['a@x.com'], bcc: ['c@x.com'], body: '' },
        false,
    );

    expect(mail.bcc).toEqual(['c@x.com']);
});
