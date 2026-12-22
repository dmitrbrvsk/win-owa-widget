// @vitest-environment jsdom
import { act, createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { Mail } from '../src/renderer/Mail';
import { DemoMailbox } from '../src/shared/mailDemo';

import { button, click, render, snapshot, typeText } from './uiWidget';

const api = vi.hoisted(() => ({ mailInbox: vi.fn(), mailMessage: vi.fn(), mailSend: vi.fn() }));
vi.mock('../src/renderer/api', () => ({ api }));

async function openInbox() {
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    const inbox = new DemoMailbox();
    api.mailInbox.mockResolvedValue(inbox.inbox(0));
    api.mailMessage.mockResolvedValue(inbox.message('demo-mail-1'));
    await render(createElement(Mail, { snap }));
    return snap;
}

it('reads a message and sends a reply using the selected mailbox', async () => {
    // Arrange
    await openInbox();
    api.mailSend.mockResolvedValue({ status: 'sent' });

    // Act
    await act(async () => document.querySelector<HTMLButtonElement>('.mail-row')!.click());
    await click('Reply');
    await typeText(document.querySelector('textarea')!, 'Thanks');
    await click('Send');

    // Assert
    expect(api.mailMessage).toHaveBeenCalledWith('work', 'demo-mail-1');
    expect(api.mailSend).toHaveBeenCalledExactlyOnceWith('work', {
        kind: 'reply',
        replyToId: 'demo-mail-1',
        body: 'Thanks',
    });
    expect(document.body.textContent).toContain('Sent Items');
});

it('blocks repeat sends after uncertain delivery and clears the draft on account switch', async () => {
    // Arrange
    const snap = await openInbox();
    api.mailSend.mockResolvedValue({ status: 'uncertain' });

    // Act
    await click('New email');
    const [to, subject] = document.querySelectorAll('input');
    await typeText(to, 'a@example.com, b@example.com');
    await typeText(subject, 'Review');
    await typeText(document.querySelector('textarea')!, 'Discuss');
    await click('Send');
    const blocked = button('Send').disabled;
    await render(createElement(Mail, { snap: { ...snap, selectedAccountId: 'other' } }));

    // Assert
    expect(blocked).toBe(true);
    expect(api.mailSend).toHaveBeenCalledExactlyOnceWith('work', {
        kind: 'new',
        to: ['a@example.com', 'b@example.com'],
        subject: 'Review',
        body: 'Discuss',
    });
    expect(document.querySelector('textarea')).toBeNull();
});
