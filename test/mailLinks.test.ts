import { expect, it, vi } from 'vitest';

import { expandedMessage } from '../src/main/mail-browse';
import { createLinkOpener } from '../src/main/mail-link';
import { type MailOperations } from '../src/main/mail-service';
import { htmlToText } from '../src/shared/html-text';
import { linksInText } from '../src/shared/meeting-url';

it.each([
    ['<a href="https://x.com/a?b=1&amp;c=2">here</a>', 'here <https://x.com/a?b=1&c=2>'],
    ['<a href="https://x.com">https://x.com</a>', 'https://x.com'],
    ["<a class=y href='https://x.com/1'><img src=a></a>end", 'end'],
    ['<a href="mailto:a@x.com">write</a>', 'write'],
    ['<a href="javascript:alert(1)">run</a>', 'run'],
    [
        '<a href="https://evil.example">https://bank.example</a>',
        'https://bank.example <https://evil.example/>',
    ],
])('keeps the address a link hides: %s', (html, text) =>
    expect(htmlToText(html, { links: true })).toBe(text),
);

it('leaves link addresses out unless asked for them', () =>
    expect(htmlToText('<a href="https://x.com">here</a>')).toBe('here'));

it('shows a letter of the mail window with its link addresses', async () => {
    const item = {
        ref: { id: 'id' },
        bodyHtml: '<a href="https://x.com/doc">Document</a>',
        to: [],
        cc: [],
        attachments: [],
        hiddenRecipientCount: 0,
    };
    const client = { message: async () => item } as unknown as MailOperations;

    const message = await expandedMessage(client, 'id');

    expect(message.body).toBe('Document <https://x.com/doc>');
});

function opener(answer: number) {
    const confirm = vi.fn<(page: Electron.MessageBoxOptions) => Promise<number>>(
        async () => answer,
    );
    const open = vi.fn(async () => {});
    const check = vi.fn();
    return {
        confirm,
        open,
        check,
        link: createLinkOpener({ confirm, open, check, en: () => true }),
    };
}

it('shows the whole address and opens it only when told to', async () => {
    const yes = opener(1);
    const no = opener(0);

    await yes.link('https://example.com/a?token=1');
    await no.link('https://example.com');

    expect(yes.confirm.mock.calls[0][0]).toMatchObject({
        message: 'Open a link to example.com?',
        detail: 'https://example.com/a?token=1',
    });
    expect(yes.open).toHaveBeenCalledExactlyOnceWith('https://example.com/a?token=1');
    expect(no.open).not.toHaveBeenCalled();
});

it('opens nothing but web links, one question at a time', async () => {
    const f = opener(1);

    await expect(f.link('file:///etc/passwd')).rejects.toThrow('cannot be opened');
    await expect(f.link(5)).rejects.toThrow('cannot be opened');
    const first = f.link('https://example.com');
    await expect(f.link('https://example.com')).rejects.toThrow();
    await first;

    expect(f.confirm).toHaveBeenCalledOnce();
});

it('opens nothing after mail was closed while the question was up', async () => {
    const f = opener(1);
    f.check
        .mockImplementationOnce(() => {})
        .mockImplementationOnce(() => {
            throw new Error('Mail is disabled or private');
        });

    await expect(f.link('https://example.com')).rejects.toThrow('disabled');

    expect(f.open).not.toHaveBeenCalled();
});

it('does not take the punctuation of a sentence into a link', () =>
    expect(linksInText('See https://x.com/a.b, then https://x.com/c?d=1!')).toEqual([
        'https://x.com/a.b',
        'https://x.com/c?d=1',
    ]));
