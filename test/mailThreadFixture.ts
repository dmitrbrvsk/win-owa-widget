import { act, createElement } from 'react';
import { vi } from 'vitest';

import { Mail } from '../src/renderer/mail';
import { type MailApi, type MailMessage, type MailSummary } from '../src/shared/mail';
import { DemoMailbox } from '../src/shared/mail-demo';

import { noDirectory, render, snapshot } from './uiWidget';

export type ThreadApi = Partial<Record<keyof MailApi, ReturnType<typeof vi.fn>>>;

export const letter = (id: string, patch: Partial<MailMessage> = {}): MailMessage => ({
    ...new DemoMailbox().message('demo-mail-1'),
    id,
    subject: id,
    body: `Body of ${id}`,
    received: '2027-01-11T09:00:00Z',
    attachments: [],
    ...patch,
});

export const row = (id: string): MailSummary => ({
    id,
    changeKey: '',
    subject: id,
    from: { name: 'Алиса', address: 'alice@example.com' },
    received: '',
    isRead: false,
    hasAttachments: false,
});

/** Opens the mail window over these conversations, one list row for each. */
export async function renderThreads(
    api: ThreadApi,
    threads: Record<string, MailMessage[]>,
    { mailMarkRead = true, listed = Object.keys(threads) } = {},
) {
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    snap.settings.mailMarkRead = mailMarkRead;
    Object.assign(api, noDirectory, {
        mailFolders: vi.fn(async () => new DemoMailbox().folders()),
        mailList: vi.fn(async () => ({ messages: listed.map(row) })),
        mailTarget: api.mailTarget ?? vi.fn(async () => null),
        onMailTarget: api.onMailTarget ?? vi.fn(() => () => {}),
        onMailChanged: api.onMailChanged ?? vi.fn(() => () => {}),
        mailThread: vi.fn(async (_account: string, id: string) => ({
            messages: structuredClone(threads[id]),
        })),
        mailChange: vi.fn(async () => ({ status: 'changed', undo: 'token' })),
        mailUndo: vi.fn(async () => ({ status: 'changed' })),
        mailSeen: vi.fn(async () => {}),
        mailAutoReply: vi.fn(async () => ({ state: 'off', message: '', external: false })),
    });
    await render(createElement(Mail, { snap }));
}

export const rows = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.mail-row'));

export const open = async (subject: string) =>
    act(async () =>
        rows()
            .find((item) => item.textContent.includes(subject))!
            .click(),
    );
