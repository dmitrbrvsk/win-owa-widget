// @vitest-environment jsdom
import { act, createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { Mail } from '../src/renderer/mail';
import { MAIL_STALE, type MailApi, type MailMessage, type MailSummary } from '../src/shared/mail';
import { DemoMailbox } from '../src/shared/mail-demo';

import { button, click, render, snapshot } from './uiWidget';

const api = vi.hoisted(() => ({}) as Record<keyof MailApi, ReturnType<typeof vi.fn>>);
vi.mock('../src/renderer/api', () => ({ api }));

const letter = (id: string, patch: Partial<MailMessage> = {}): MailMessage => ({
    ...new DemoMailbox().message('demo-mail-1'),
    id,
    subject: id,
    body: `Body of ${id}`,
    received: '2027-01-11T09:00:00Z',
    attachments: [],
    ...patch,
});
const threads: Record<string, MailMessage[]> = {
    first: [
        letter('older', { isRead: true, received: '2027-01-10T09:00:00Z' }),
        letter('in-inbox'),
        letter('in-sent', { parentFolderId: 'sentitems', isRead: true }),
    ],
    second: [letter('second-1')],
};
const row = (id: string): MailSummary => ({
    id,
    changeKey: '',
    subject: id,
    from: { name: 'Алиса', address: 'alice@example.com' },
    received: '',
    isRead: false,
    hasAttachments: false,
});

async function setup({ mailMarkRead = true } = {}) {
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    snap.settings.mailMarkRead = mailMarkRead;
    Object.assign(api, {
        mailFolders: vi.fn(async () => new DemoMailbox().folders()),
        mailList: vi.fn(async () => ({ messages: [row('first'), row('second')] })),
        mailThread: vi.fn(async (_account: string, id: string) => ({
            messages: structuredClone(threads[id]),
        })),
        mailChange: vi.fn(async () => ({ status: 'changed', undo: 'token' })),
        mailUndo: vi.fn(async () => ({ status: 'changed' })),
        mailSeen: vi.fn(async () => {}),
    });
    await render(createElement(Mail, { snap }));
}

const rows = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.mail-row'));
const open = async (subject: string) =>
    act(async () =>
        rows()
            .find((item) => item.textContent.includes(subject))!
            .click(),
    );
const bar = () => document.querySelector('.mail-thread > .mail-tools');
const wait = async (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

it('expands the newest message and keeps the others as one line', async () => {
    await setup();
    await open('first');
    expect(document.querySelectorAll('.mail-thread article')).toHaveLength(1);
    expect(document.querySelectorAll('.mail-collapsed')).toHaveLength(2);
    await act(async () => document.querySelector<HTMLButtonElement>('.mail-collapsed')!.click());
    expect(document.querySelectorAll('.mail-thread article')).toHaveLength(2);
});

it('deletes the conversation messages of the current folder and offers undo', async () => {
    await setup();
    await open('first');
    await click('Delete');
    expect(api.mailChange).toHaveBeenCalledExactlyOnceWith(
        'work',
        ['older', 'in-inbox'],
        'move',
        'deleteditems',
    );
    expect(rows()).toHaveLength(1);
    expect(api.mailList).toHaveBeenCalledOnce();
    await click('Undo');
    expect(api.mailUndo).toHaveBeenCalledExactlyOnceWith('work', 'token');
    expect(rows()).toHaveLength(2);
});

it('does not repeat the toolbar of the only message of the folder', async () => {
    await setup();
    const only = (sent: string) => ({
        messages: [
            letter('mine', { parentFolderId: 'sentitems', received: sent }),
            letter('theirs'),
        ],
    });
    api.mailThread.mockResolvedValueOnce(only('2027-01-10T09:00:00Z'));
    await open('first');
    expect(bar()).toBeNull();
    // Once my reply is the newest, the folder message is collapsed and needs the buttons above.
    api.mailThread.mockResolvedValueOnce(only('2027-01-12T09:00:00Z'));
    await open('second');
    expect(bar()).not.toBeNull();
});

it('has no conversation buttons in a search of all folders and no delete in trash', async () => {
    await setup();
    await open('first');
    expect(bar()).not.toBeNull();
    await act(async () => document.querySelector<HTMLInputElement>('.mail-scope input')!.click());
    await act(async () => {
        const input = document.querySelector<HTMLInputElement>('input[type=search]')!;
        Reflect.set(HTMLInputElement.prototype, 'value', 'x', input);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('Search');
    await open('first');
    expect(bar()).toBeNull();
    api.mailThread.mockResolvedValue({
        messages: [letter('gone', { parentFolderId: 'deleteditems' })],
    });
    await click('Удаленные');
    await open('first');
    expect(() => button('Delete')).toThrow();
});

it('does not mark a conversation left within a second', async () => {
    vi.useFakeTimers();
    await setup();
    await open('first');
    await wait(900);
    await open('second');
    await wait(1100);
    expect(api.mailSeen).toHaveBeenCalledExactlyOnceWith('work', ['second-1']);
    expect(rows()[1].classList.contains('unread')).toBe(false);
});

it('marks only unread messages and leaves a manual unread alone', async () => {
    vi.useFakeTimers();
    await setup();
    await open('first');
    await wait(500);
    await click('Mark as read');
    await click('Mark as unread');
    await wait(5000);
    expect(api.mailSeen).not.toHaveBeenCalled();
    await open('second');
    await wait(1100);
    await click('Mark as unread');
    await wait(5000);
    expect(api.mailSeen).toHaveBeenCalledExactlyOnceWith('work', ['second-1']);
});

it('marks nothing when the setting is off', async () => {
    vi.useFakeTimers();
    await setup({ mailMarkRead: false });
    await open('first');
    await wait(5000);
    expect(api.mailSeen).not.toHaveBeenCalled();
});

it('reloads a stale list and opens the conversation', async () => {
    await setup();
    api.mailThread.mockRejectedValueOnce(new Error(MAIL_STALE));
    await open('first');
    expect(api.mailList).toHaveBeenCalledTimes(2);
    expect(document.querySelector('.mail-thread article')).not.toBeNull();
    expect(document.body.textContent).not.toContain('Refresh mail');
});

it('repeats an action once after reloading a stale list', async () => {
    await setup();
    await open('first');
    api.mailChange.mockRejectedValue(new Error(MAIL_STALE));
    await click('Delete');
    expect(api.mailChange).toHaveBeenCalledTimes(2);
    expect(api.mailList).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role=alert]')?.textContent).toBe(MAIL_STALE);
});
