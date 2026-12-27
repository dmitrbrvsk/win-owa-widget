// @vitest-environment jsdom
import { act, createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { Mail } from '../src/renderer/mail';
import { mailMock } from '../src/renderer/mail-mock';
import { type MailApi, type MailSummary } from '../src/shared/mail';

import { button, click, render, snapshot } from './uiWidget';

const api = vi.hoisted(() => ({}) as MailApi);
vi.mock('../src/renderer/api', () => ({ api }));

function setup() {
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    snap.settings.language = 'ru';
    Object.assign(
        api,
        mailMock(() => snap),
    );
    return snap;
}

const row = (id: string, subject: string): MailSummary => ({
    id,
    changeKey: '',
    subject,
    from: { name: 'Алиса', address: 'alice@example.com' },
    received: '',
    isRead: true,
    hasAttachments: false,
});
const texts = (selector: string) =>
    Array.from(document.querySelectorAll(selector), (item) => item.textContent);
const rowSubjects = () => texts('.mail-row strong');
const scrollToEnd = async () =>
    act(async () => document.querySelector('.mail-list')!.dispatchEvent(new Event('scroll')));

it('appends the next page when the list is scrolled to the end', async () => {
    const snap = setup();
    const list = vi
        .spyOn(api, 'mailList')
        .mockResolvedValueOnce({ messages: [row('1', 'First')], cursor: 'page-2' })
        .mockResolvedValueOnce({ messages: [row('2', 'Second')] });
    await render(createElement(Mail, { snap }));
    await scrollToEnd();
    await scrollToEnd();
    expect(list).toHaveBeenLastCalledWith('work', 'inbox', '', 'page-2', 'all');
    expect(list).toHaveBeenCalledTimes(2);
    expect(rowSubjects()).toEqual(['First', 'Second']);
});

it('marks a letter of high importance in its row', async () => {
    const snap = setup();
    vi.spyOn(api, 'mailList').mockResolvedValue({
        messages: [{ ...row('1', 'First'), isImportant: true }, row('2', 'Second')],
    });

    await render(createElement(Mail, { snap }));

    expect(texts('.mail-row .mail-important')).toEqual(['!']);
});

it('keeps the loaded rows when the next page fails and retries it on the button', async () => {
    const snap = setup();
    vi.spyOn(api, 'mailList')
        .mockResolvedValueOnce({ messages: [row('1', 'First')], cursor: 'page-2' })
        .mockRejectedValueOnce(new Error('Offline'))
        .mockResolvedValueOnce({ messages: [row('2', 'Second')] });
    await render(createElement(Mail, { snap }));
    await click('Показать ещё');
    expect(document.querySelector('.mail-list [role=alert]')?.textContent).toBe('Offline');
    expect(rowSubjects()).toEqual(['First']);
    await click('Показать ещё');
    expect(rowSubjects()).toEqual(['First', 'Second']);
    expect(() => button('Показать ещё')).toThrow();
});

it('lists system folders first and opens the chosen one', async () => {
    const snap = setup();
    vi.spyOn(api, 'mailFolders').mockResolvedValue([
        { id: 'projects', name: 'Проекты', unread: 0 },
        { id: 'archive', name: 'Архив', unread: 0 },
        { id: 'sentitems', name: 'Отправленные', unread: 0 },
        { id: 'inbox', name: 'Входящие', unread: 2 },
    ]);
    const list = vi.spyOn(api, 'mailList');
    await render(createElement(Mail, { snap }));
    expect(texts('.mail-folder-name')).toEqual(['Входящие', 'Отправленные', 'Архив', 'Проекты']);
    await click('Архив');
    expect(list).toHaveBeenLastCalledWith('work', 'archive', '', undefined, 'all');
    expect(button('Архив').getAttribute('aria-current')).toBe('true');
});

it('reads only the first page again when the check finds news', async () => {
    const snap = setup();
    let changed: (accountId?: string) => void = () => {};
    vi.spyOn(api, 'onMailChanged').mockImplementation((callback) => {
        changed = callback;
        return () => {};
    });
    const at = (subject: string, day: number) => ({
        ...row(subject, subject),
        received: `2027-01-${day}T09:00:00Z`,
    });
    const list = vi
        .spyOn(api, 'mailList')
        .mockResolvedValueOnce({ messages: [at('Third', 12), at('Second', 11)], cursor: 'two' })
        .mockResolvedValueOnce({ messages: [at('First', 10)], cursor: 'three' })
        // Meanwhile "Third" was deleted elsewhere and a new letter came.
        .mockResolvedValueOnce({ messages: [at('Fourth', 13), at('Second', 11)], cursor: 'two' })
        .mockResolvedValueOnce({ messages: [] });
    await render(createElement(Mail, { snap }));
    await click('Показать ещё');
    await act(async () => changed(snap.selectedAccountId));
    expect(list).toHaveBeenCalledTimes(3);
    expect(rowSubjects()).toEqual(['Fourth', 'Second', 'First']);
    await click('Показать ещё');
    expect(list).toHaveBeenLastCalledWith('work', 'inbox', '', 'three', 'all');
});

it('reads only the folder chosen last while another is still loading', async () => {
    const snap = setup();
    vi.spyOn(api, 'mailFolders').mockResolvedValue([
        { id: 'inbox', name: 'Входящие', unread: 0 },
        { id: 'sentitems', name: 'Отправленные', unread: 0 },
        { id: 'archive', name: 'Архив', unread: 0 },
        { id: 'projects', name: 'Проекты', unread: 0 },
    ]);
    const answers: Array<(page: { messages: MailSummary[] }) => void> = [];
    const list = vi.spyOn(api, 'mailList').mockImplementation(
        () =>
            new Promise((done) => {
                answers.push(done);
            }),
    );
    await render(createElement(Mail, { snap }));
    await click('Архив');
    await click('Проекты');
    await click('Отправленные');
    expect(list).toHaveBeenCalledTimes(1);
    await act(async () => answers[0]({ messages: [] }));
    expect(list.mock.calls.map(([, folder]) => folder)).toEqual(['inbox', 'sentitems']);
    await act(async () => answers[1]({ messages: [row('1', 'Latest')] }));
    expect(rowSubjects()).toEqual(['Latest']);
});

it('names a letter without a sender or a subject and shows its flag', async () => {
    const snap = setup();
    vi.spyOn(api, 'mailList').mockResolvedValue({
        messages: [{ ...row('1', ''), from: { name: '', address: '' }, isFlagged: true }],
    });

    await render(createElement(Mail, { snap }));

    expect(rowSubjects()).toEqual(['(Без темы)']);
    expect(document.querySelector('.mail-row')!.textContent).toContain('Неизвестный отправитель');
    expect(document.querySelector('.mail-row .mail-flag')?.ariaLabel).toBe('С флагом');
});
