// @vitest-environment jsdom
import { act, createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { Mail } from '../src/renderer/mail';
import { mailMock } from '../src/renderer/mail-mock';
import { type MailApi, type MailThreadView } from '../src/shared/mail';
import { DemoMailbox } from '../src/shared/mail-demo';

import { button, click, noDirectory, render, snapshot, typeText } from './uiWidget';

const api = vi.hoisted(() => ({}) as MailApi);
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

function setup(language: 'ru' | 'en' = 'en') {
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    snap.settings.language = language;
    Object.assign(
        api,
        noDirectory,
        mailMock(() => snap),
    );
    return snap;
}

async function folder(id: string) {
    const select = document.querySelector<HTMLSelectElement>('.mail-nav select')!;
    await act(async () => {
        select.value = id;
        select.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

const rows = () => document.querySelectorAll<HTMLButtonElement>('.mail-row');
const openRow = async (index: number) => act(async () => rows()[index].click());

it('searches the selected folder and the mailbox and clears results on folder change', async () => {
    // Arrange
    const snap = setup('ru');
    const list = vi.spyOn(api, 'mailList');
    await render(createElement(Mail, { snap }));
    await folder('sentitems');
    const input = document.querySelector<HTMLInputElement>('input[type=search]')!;

    // Act
    await typeText(input, ' Мария ');
    await click('Найти');
    expect(document.body.textContent).toContain('Ничего не найдено');
    await act(async () => document.querySelector<HTMLInputElement>('.mail-scope input')!.click());
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Мария');
    await folder('inbox');

    // Assert
    expect(list).toHaveBeenCalledWith('work', 'sentitems', 'Мария', undefined, 'all');
    expect(list).toHaveBeenCalledWith('work', 'msgfolderroot', 'Мария', undefined, 'all');
    expect(list).toHaveBeenLastCalledWith('work', 'inbox', '', undefined, 'all');
    expect(document.querySelector<HTMLInputElement>('input[type=search]')!.value).toBe('');
    expect(rows()).toHaveLength(2);
});

it('starts the list over when a search is cleared', async () => {
    // Arrange
    const snap = setup();
    const list = vi.spyOn(api, 'mailList');
    await render(createElement(Mail, { snap }));
    const input = document.querySelector<HTMLInputElement>('input[type=search]')!;
    list.mockResolvedValueOnce({ messages: [], cursor: 'next-page' });
    // Act
    await typeText(input, 'team');
    await click('Search');
    await click('Show more');
    await typeText(input, '');
    // Assert
    expect(list).toHaveBeenCalledWith('work', 'inbox', 'team', 'next-page', 'all');
    expect(list).toHaveBeenLastCalledWith('work', 'inbox', '', undefined, 'all');
    expect(() => button('Show more')).toThrow();
    expect(rows()).toHaveLength(2);
});

it('renders a conversation and ties preview and save to the selected message', async () => {
    // Arrange
    const snap = setup();
    const files = vi.spyOn(api, 'mailFiles');
    await render(createElement(Mail, { snap }));
    // Act
    await openRow(0);
    expect(document.querySelectorAll('.mail-reader article')).toHaveLength(1);
    expect(document.querySelectorAll('.mail-collapsed')).toHaveLength(1);
    await openRow(1);
    expect(files).not.toHaveBeenCalled();
    await click('Preview Повестка.txt');
    const preview = document.querySelector('pre')?.textContent;
    await click('Save Повестка.txt');
    // Assert
    expect(document.querySelector('.mail-reader img')).toBeNull();
    expect(preview).toContain('Следующие задачи');
    expect(files.mock.calls).toEqual([
        ['work', 'demo-mail-2', 'preview', 'notes'],
        ['work', 'demo-mail-2', 'save', 'notes'],
    ]);
    expect(document.body.textContent).toContain('Files saved — 1');
});

it('discards late conversation responses after switching folders', async () => {
    // Arrange
    const snap = setup();
    const deferred = Promise.withResolvers<MailThreadView>();
    const thread = await api.mailThread('work', 'demo-mail-1');
    vi.spyOn(api, 'mailThread').mockReturnValueOnce(deferred.promise);
    await render(createElement(Mail, { snap }));
    // Act
    await openRow(0);
    await folder('archive');
    await act(async () => deferred.resolve(thread));
    // Assert
    expect(document.querySelector('.mail-reader article')).toBeNull();
    expect(document.body.textContent).toContain('Select a conversation');
    expect(rows()).toHaveLength(0);
});

it('fetches a partial message only on request and offers its attachments', async () => {
    // Arrange
    const snap = setup();
    const full = await api.mailMessage('work', 'demo-mail-2');
    vi.spyOn(api, 'mailThread').mockResolvedValueOnce({
        messages: [{ ...full, attachments: [], canExpand: true }],
    });
    const get = vi.spyOn(api, 'mailMessage');
    await render(createElement(Mail, { snap }));
    // Act
    await openRow(1);
    expect(get).not.toHaveBeenCalled();
    await click('Load message and attachments');
    // Assert
    expect(get).toHaveBeenCalledExactlyOnceWith('work', 'demo-mail-2');
    expect(button('Preview Повестка.txt').disabled).toBe(false);
});

it('toggles read status and flags for a single message without losing the search', async () => {
    const snap = setup();
    const change = vi.spyOn(api, 'mailChange');
    vi.useFakeTimers();
    await render(createElement(Mail, { snap }));
    await typeText(document.querySelector<HTMLInputElement>('input[type=search]')!, 'Иван');
    await click('Search');
    await openRow(0);
    await click('Mark as read');
    expect(rows()[0].classList.contains('unread')).toBe(false);
    // The counters follow once the changes settle.
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(document.querySelector('option[value=inbox]')?.textContent).toBe('Входящие');
    await click('Mark as unread');
    expect(rows()[0].classList.contains('unread')).toBe(true);
    await click('Flag');
    expect(rows()[0].querySelector('[aria-label=Flagged]')).not.toBeNull();
    expect(button('Remove flag').getAttribute('aria-pressed')).toBe('true');
    await click('Remove flag');
    expect(rows()[0].querySelector('.mail-flag')).toBeNull();
    expect(document.querySelector<HTMLInputElement>('input[type=search]')!.value).toBe('Иван');
    expect(document.querySelectorAll('article')).toHaveLength(1);
    expect(change.mock.calls).toEqual(
        ['read', 'unread', 'flag', 'unflag'].map((action) => [
            'work',
            ['demo-mail-1'],
            action,
            undefined,
        ]),
    );
});

it('excludes the actual message folder and moves without a confirmation', async () => {
    const snap = setup('ru');
    const confirm = vi.fn();
    vi.stubGlobal('confirm', confirm);
    await render(createElement(Mail, { snap }));
    await openRow(0);
    await act(async () => document.querySelector<HTMLButtonElement>('.mail-collapsed')!.click());
    const [inbox, sent] = document.querySelectorAll<HTMLSelectElement>('.mail-tools select');
    expect(inbox.querySelector('option[value=inbox]')).toBeNull();
    expect(sent.querySelector('option[value=sentitems]')).toBeNull();
    await act(async () => {
        inbox.value = 'archive';
        inbox.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(1);
    expect(document.body.textContent).toContain('Письмо перемещено в Архив');
    expect(document.querySelector('article')).toBeNull();
    await folder('archive');
    expect(rows()[0].textContent).toContain('Иван Иванов');
    await folder('sentitems');
    expect(rows()).toHaveLength(1);
});

it('disables competing actions and warns on uncertain changes in individual message view', async () => {
    const snap = setup();
    const pending = Promise.withResolvers<{ status: 'uncertain' }>();
    const change = vi.spyOn(api, 'mailChange').mockReturnValueOnce(pending.promise);
    await render(createElement(Mail, { snap }));
    await folder(':ews');
    await openRow(1);
    await click('Flag');
    expect(button('Mark as unread').disabled).toBe(true);
    expect(button('Reply').disabled).toBe(true);
    expect(rows()[0].disabled).toBe(true);
    await act(async () => pending.resolve({ status: 'uncertain' }));
    expect(document.querySelector('[role=alert]')?.textContent).toContain('Change not confirmed');
    expect(change).toHaveBeenCalledExactlyOnceWith('work', ['demo-mail-2'], 'flag', undefined);
    expect(document.querySelector('article')).toBeNull();
});

const replyButtons = () =>
    Array.from(document.querySelectorAll('article:first-of-type .mail-sender button'), (item) =>
        item.textContent.trim(),
    );

it('offers reply to everyone and forward, but only reply in the classic view', async () => {
    const snap = setup();
    await render(createElement(Mail, { snap }));
    await openRow(0);
    expect(replyButtons()).toEqual(['Reply', 'Reply all', 'Forward', 'Meeting']);
    await folder(':ews');
    await openRow(0);
    expect(replyButtons()).toEqual(['Reply']);
});

it('shows only the letters of the chosen filter, and offers none while searching', async () => {
    const snap = setup();
    const list = vi.spyOn(api, 'mailList');
    await render(createElement(Mail, { snap }));
    const filter = () => document.querySelector<HTMLSelectElement>('select.mail-filter')!;

    await act(async () => {
        filter().value = 'attachments';
        filter().dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(list).toHaveBeenLastCalledWith('work', 'inbox', '', undefined, 'attachments');
    expect(rows()).toHaveLength(1);

    await typeText(document.querySelector<HTMLInputElement>('input[type=search]')!, 'team');
    await click('Search');

    expect([filter().value, filter().disabled]).toEqual(['all', true]);
});

it('asks for a meeting with the people of the opened letter', async () => {
    const snap = setup();
    const find = vi.spyOn(api, 'mailFindTime').mockResolvedValue();
    await render(createElement(Mail, { snap }));
    await openRow(0);
    await click('Meeting');
    expect(find).toHaveBeenCalledExactlyOnceWith('work', 'demo-mail-1');
});

it('asks the main process to open a link of the letter', async () => {
    const snap = setup();
    const open = vi.spyOn(api, 'mailOpenLink').mockResolvedValue();
    vi.spyOn(api, 'mailThread').mockResolvedValue({
        messages: [
            { ...new DemoMailbox().message('demo-mail-1'), body: 'See https://x.com/a now' },
        ],
    });
    await render(createElement(Mail, { snap }));
    await openRow(0);

    await act(async () => document.querySelector<HTMLAnchorElement>('.mail-body a')!.click());

    expect(open).toHaveBeenCalledExactlyOnceWith('https://x.com/a');
});

it('forwards to the typed recipients and shows everyone a reply reaches', async () => {
    const snap = setup();
    const send = vi.spyOn(api, 'mailSend').mockResolvedValue({ status: 'sent' });
    await render(createElement(Mail, { snap }));
    await openRow(0);
    await click('Reply all');
    expect(document.querySelector('.mail-compose')?.textContent).toContain(
        'i.ivanov@example.com, you@example.com',
    );
    await click('Close draft');
    await click('Forward');
    await typeText(document.querySelector('.mail-compose input')!, 'a@example.com');
    await typeText(document.querySelector('textarea')!, 'FYI');
    await click('Send');
    expect(send).toHaveBeenCalledExactlyOnceWith('work', {
        kind: 'forward',
        replyToId: 'demo-mail-1',
        to: ['a@example.com'],
        body: 'FYI',
    });
});
