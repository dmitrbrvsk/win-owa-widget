// @vitest-environment jsdom
import { act, createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { Mail } from '../src/renderer/mail';
import { mailMock } from '../src/renderer/mail-mock';
import { type MailApi } from '../src/shared/mail';

import { click, noDirectory, render, snapshot, typeText } from './uiWidget';

const api = vi.hoisted(() => ({}) as MailApi);
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

async function setup() {
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    Object.assign(
        api,
        noDirectory,
        mailMock(() => snap),
    );
    await render(createElement(Mail, { snap }));
}

async function press(code: string, keys: KeyboardEventInit = {}, target: Element = document.body) {
    await act(async () => {
        target.dispatchEvent(
            new KeyboardEvent('keydown', { ...keys, code, bubbles: true, cancelable: true }),
        );
    });
}

const rows = () => Array.from(document.querySelectorAll('.mail-row'));
const selected = () => rows().findIndex((row) => row.getAttribute('aria-pressed') === 'true');
const editor = () => document.querySelector('.mail-compose h2')?.textContent;
const body = () => document.querySelector('textarea')!;
/** Whether the window would hold the page back instead of closing. */
const holdsPage = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

it('moves through the list with the arrows', async () => {
    await setup();
    await press('ArrowDown');
    expect(selected()).toBe(0);
    await press('ArrowDown');
    await press('ArrowDown');
    expect(selected()).toBe(1);
    await press('ArrowUp');
    expect(selected()).toBe(0);
});

it.each<[string, KeyboardEventInit, string]>([
    ['KeyR', {}, 'Reply'],
    ['KeyR', { shiftKey: true }, 'Reply to everyone'],
    ['KeyF', {}, 'Forward'],
    ['KeyN', {}, 'New email'],
])('opens the editor on %s %o', async (code, keys, title) => {
    await setup();
    await press('ArrowDown');
    await press(code, keys);
    expect(editor()).toBe(title);
});

it('leaves keys alone in fields and with system modifiers', async () => {
    await setup();
    await press('ArrowDown', {}, document.querySelector('input[type=search]')!);
    await press('KeyN', { ctrlKey: true });
    await press('KeyN', { metaKey: true });
    await press('KeyN', { altKey: true });
    expect(selected()).toBe(-1);
    expect(editor()).toBeUndefined();
});

it('deletes the opened conversation with Delete', async () => {
    await setup();
    const change = vi.spyOn(api, 'mailChange');
    await press('ArrowDown');
    await press('Delete');
    expect(change).toHaveBeenCalledExactlyOnceWith('work', ['demo-mail-1'], 'move', 'deleteditems');
    expect(rows()).toHaveLength(1);
});

it('asks before closing a typed draft and keeps the text on refusal', async () => {
    await setup();
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('confirm', confirm);
    await press('KeyN');
    expect(holdsPage()).toBe(false);
    await typeText(body(), 'Draft text');
    expect(holdsPage()).toBe(true);
    await click('Close draft');
    expect(body().value).toBe('Draft text');
    await click('Close draft');
    expect(editor()).toBeUndefined();
    expect(holdsPage()).toBe(false);
});
