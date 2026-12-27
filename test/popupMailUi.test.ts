// @vitest-environment jsdom
import { act, createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { PopupMail } from '../src/renderer/popup-mail';
import { type MailUnreadItem } from '../src/shared/mail';
import { type Snapshot } from '../src/shared/types';

import { click, render, snapshot } from './uiWidget';

const api = vi.hoisted(() => ({
    mailUnread: vi.fn(),
    openMail: vi.fn(),
    onMailChanged: vi.fn(),
}));
vi.mock('../src/renderer/api', () => ({ api }));

let changed: () => void;

const item = (id: string): MailUnreadItem => ({
    id,
    changeKey: '',
    subject: `Subject ${id}`,
    from: { name: `Sender ${id}`, address: `${id}@example.com` },
    received: '2026-12-27T12:00:00Z',
    isRead: false,
    hasAttachments: false,
    accountLabel: id === 'a' ? 'Work' : undefined,
});

function mailSnapshot(patch: Partial<Snapshot['settings']> = {}, mailUnread = 7): Snapshot {
    const snap = snapshot();
    Object.assign(snap.settings, { mailEnabled: true, ...patch });
    return { ...snap, mailUnread };
}
const show = (snap: Snapshot, onError: (message: string) => void = () => {}) =>
    render(createElement(PopupMail, { snap, lang: 'ru', onError }));
const rows = () => document.querySelectorAll('.popup-mail-row');

beforeEach(() => {
    api.mailUnread.mockResolvedValue(['a', 'b'].map(item));
    api.openMail.mockResolvedValue(undefined);
    api.onMailChanged.mockImplementation((callback: () => void) => {
        changed = callback;
        return () => {};
    });
});

it('shows the number and lists the letters when opened', async () => {
    await show(mailSnapshot());
    expect(api.mailUnread).not.toHaveBeenCalled();
    await click('Почта 7');
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain('Sender a');
    expect(rows()[0].textContent).toContain('Subject a');
    expect(rows()[0].textContent).toContain('Work');
});

it('reads the list again when the check found something', async () => {
    await show(mailSnapshot());
    await click('Почта 7');
    api.mailUnread.mockResolvedValue([item('c')]);
    await act(async () => changed());
    expect(rows()[0].textContent).toContain('Sender c');
});

it('opens the clicked letter', async () => {
    await show(mailSnapshot());
    await click('Почта 7');
    await act(async () => (rows()[0] as HTMLButtonElement).click());
    expect(api.openMail).toHaveBeenCalledExactlyOnceWith({
        accountId: undefined,
        conversation: 'a',
    });
});

it('shows no letters when the list cannot be read', async () => {
    api.mailUnread.mockRejectedValue(new Error('Offline'));
    await show(mailSnapshot());

    await click('Почта 7');

    expect(rows()).toHaveLength(0);
});

it('says why a letter did not open', async () => {
    api.openMail.mockRejectedValue(new Error('Window failed'));
    const onError = vi.fn();
    await show(mailSnapshot(), onError);
    await click('Почта 7');

    await act(async () => (rows()[0] as HTMLButtonElement).click());

    expect(onError).toHaveBeenCalledExactlyOnceWith('Window failed');
});

it.each([
    ['nothing is unread', {}, 0],
    ['the block is switched off', { mailTray: false }, 7],
    ['privacy is on', { privacyMode: true }, 7],
    ['mail is disabled', { mailEnabled: false }, 7],
])('is not drawn when %s', async (_name, patch, unread) => {
    await show(mailSnapshot(patch, unread));
    expect(document.querySelector('.popup-mail')).toBeNull();
});
