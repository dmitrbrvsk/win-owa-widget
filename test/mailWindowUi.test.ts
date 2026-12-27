// @vitest-environment jsdom
import { act, createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { Mail } from '../src/renderer/mail';
import { MailButton } from '../src/renderer/mail-button';
import { mailMock } from '../src/renderer/mail-mock';
import { DemoMailbox } from '../src/shared/mail-demo';

import { button, click, render, snapshot, typeText } from './uiWidget';

const api = vi.hoisted(() => ({
    mailFolders: vi.fn(async () => []),
    mailList: vi.fn(async () => ({ messages: [] })),
    mailThread: vi.fn(),
    mailInbox: vi.fn(),
    mailMessage: vi.fn(),
    mailSend: vi.fn(),
    openMail: vi.fn(),
    openSettings: vi.fn(),
    openCalendar: vi.fn(),
}));
vi.mock('../src/renderer/api', () => ({ api }));

async function individualMessages() {
    const folder = document.querySelector<HTMLSelectElement>('.mail-nav select')!;
    await act(async () => {
        folder.value = ':ews';
        folder.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

async function openInbox() {
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    const inbox = new DemoMailbox();
    api.mailInbox.mockResolvedValue(inbox.inbox(0));
    api.mailMessage.mockResolvedValue(inbox.message('demo-mail-1'));
    await render(createElement(Mail, { snap }));
    await individualMessages();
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
    const [to, subject] = document.querySelectorAll<HTMLInputElement>('.mail-compose input');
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

it('hides the inbox in privacy mode and offers settings without fetching mail', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.language = 'ru';
    snap.settings.mailEnabled = true;
    snap.settings.privacyMode = true;

    // Act
    await render(createElement(MailButton, { snap }));
    const hidden = document.querySelector('button') === null;
    await render(createElement(Mail, { snap }));
    await click('Настройки');

    // Assert
    expect(hidden).toBe(true);
    expect(document.body.textContent).toContain('Почта выключена');
    expect(api.openSettings).toHaveBeenCalledOnce();
    expect(api.mailInbox).not.toHaveBeenCalled();
});

it('clears the error when opening mail succeeds on retry', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    api.openMail.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce(undefined);
    await render(createElement(MailButton, { snap }));

    // Act
    await click('Mail');
    const firstError = document.querySelector('[role=alert]')?.textContent;
    await click('Mail');

    // Assert
    expect(firstError).toBe('Unavailable');
    expect(document.querySelector('[role=alert]')).toBeNull();
});

it('recovers from an inbox failure and navigates an empty page using the server offset', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    snap.settings.language = 'ru';
    snap.demo = true;
    const inbox = new DemoMailbox();
    api.mailInbox
        .mockRejectedValueOnce(new Error('Offline'))
        .mockResolvedValueOnce({ ...inbox.inbox(0), nextOffset: 32 })
        .mockResolvedValueOnce(inbox.inbox(32))
        .mockResolvedValueOnce(inbox.inbox(0));
    await render(createElement(Mail, { snap }));
    await individualMessages();

    // Act
    const failure = document.querySelector('[role=alert]')?.textContent;
    await click('Обновить');
    await click('Дальше');
    const empty = document.querySelector('.mail-list')?.textContent;
    await click('Назад');

    // Assert
    expect(failure).toBe('Offline');
    expect(api.mailInbox.mock.calls).toEqual([
        ['work', 0],
        ['work', 0],
        ['work', 32],
        ['work', 0],
    ]);
    expect(empty).toContain('На этой странице нет писем');
    expect(button('Назад').disabled).toBe(true);
    expect(document.body.textContent).toContain('Вложения');
    expect(document.body.textContent).toContain('Демо');
});

it('shows a message error without losing the inbox and uses Reply-To on the next message', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    snap.settings.language = 'ru';
    const inbox = new DemoMailbox();
    const page = inbox.inbox(0);
    page.messages[1] = {
        ...page.messages[1],
        subject: '',
        from: { name: '', address: '' },
        received: '',
    };
    api.mailInbox.mockResolvedValue(page);
    api.mailMessage.mockRejectedValueOnce(new Error('Message unavailable')).mockResolvedValueOnce({
        ...inbox.message('demo-mail-2'),
        body: '',
        subject: '',
        replyTo: [{ name: '', address: 'team@example.com' }],
    });
    await render(createElement(Mail, { snap }));
    await individualMessages();
    const rows = document.querySelectorAll<HTMLButtonElement>('.mail-row');

    // Act
    await act(async () => rows[0].click());
    const failure = document.querySelector('[role=alert]')?.textContent;
    await act(async () => rows[1].click());
    const content = document.querySelector('article')?.textContent;
    await click('Ответить');

    // Assert
    expect(failure).toBe('Message unavailable');
    expect(rows[1].textContent).toContain('Неизвестный отправитель');
    expect(content).toContain('(Без темы)');
    expect(content).toContain('(Нет текста)');
    expect(document.querySelector('.mail-compose')?.textContent).toContain('team@example.com');
    expect(document.querySelector('[role=alert]')).toBeNull();
});

it('keeps the draft on send failure and clears it on explicit close', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    snap.settings.language = 'ru';
    api.mailInbox.mockResolvedValue(new DemoMailbox().inbox(0));
    api.mailSend.mockRejectedValueOnce(new Error('Offline'));
    await render(createElement(Mail, { snap }));
    await click('Написать');
    const [to, subject] = document.querySelectorAll<HTMLInputElement>('.mail-compose input');
    await typeText(to, 'a@example.com');
    await typeText(subject, 'Тема');
    await typeText(document.querySelector('textarea')!, 'Текст');

    // Act
    await click('Отправить');
    const error = document.querySelector('[role=alert]')?.textContent;
    const draft = document.querySelector('textarea')!.value;
    await click('Закрыть черновик');
    await click('Написать');

    // Assert
    expect(error).toBe('Offline');
    expect(draft).toBe('Текст');
    expect(document.querySelector('textarea')!.value).toBe('');
    expect(api.mailSend).toHaveBeenCalledOnce();
});

it('checks the active demo mailbox and asks before simulating a reply', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    const mail = mailMock(() => snap);
    const confirmSend = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('confirm', confirmSend);

    // Act
    const page = await mail.mailInbox('work', 0);
    const message = await mail.mailMessage('work', page.messages[0].id);
    const reply = await mail.mailSend('work', {
        kind: 'reply',
        replyToId: message.id,
        body: 'Reply',
    });
    const send = await mail.mailSend('work', {
        kind: 'new',
        to: ['a@example.com'],
        subject: 'Demo',
        body: 'Test',
    });
    snap.settings.privacyMode = true;

    // Assert
    expect(reply.status).toBe('cancelled');
    expect(send.status).toBe('sent');
    expect(confirmSend).toHaveBeenCalledWith(expect.stringContaining(message.from.address));
    await expect(mail.mailInbox('work', 0)).rejects.toThrow('disabled');
    snap.settings.privacyMode = false;
    await expect(mail.mailMessage('other', message.id)).rejects.toThrow('account changed');
});

it('undoes a bulk move in the demo mailbox once', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    const mail = mailMock(() => snap);
    const inbox = async () => (await mail.mailInbox('work', 0)).messages.map((m) => m.id);

    // Act
    const moved = await mail.mailChange(
        'work',
        ['demo-mail-1', 'demo-mail-2'],
        'move',
        'deleteditems',
    );
    const emptied = await inbox();
    const { undo } = moved as { undo: string };
    const undone = await mail.mailUndo('work', undo);

    // Assert
    expect(emptied).toEqual([]);
    expect(undone).toEqual({ status: 'changed' });
    expect(await inbox()).toEqual(['demo-mail-1', 'demo-mail-2']);
    await expect(mail.mailUndo('work', undo)).rejects.toThrow('Nothing to undo');
});

it('offers no reply for a draft', async () => {
    await openInbox();
    api.mailMessage.mockResolvedValue({
        ...new DemoMailbox().message('demo-mail-1'),
        isDraft: true,
    });
    await act(async () => document.querySelector<HTMLButtonElement>('.mail-row')!.click());
    expect(document.querySelector('article')).not.toBeNull();
    expect(document.querySelectorAll('article .mail-sender button')).toHaveLength(0);
});
