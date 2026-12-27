// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Mail } from '../src/renderer/mail';
import { mailMock } from '../src/renderer/mail-mock';
import { MailPreferences } from '../src/renderer/mail-preferences';
import { type MailApi } from '../src/shared/mail';

import { click, noDirectory, render, snapshot, typeText } from './uiWidget';

const api = vi.hoisted(() => ({}) as MailApi);
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

async function openWindow() {
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    snap.settings.language = 'en';
    snap.settings.mailSignature = 'Anna\nSales';
    Object.assign(
        api,
        noDirectory,
        mailMock(() => snap),
    );
    await render(h(Mail, { snap }));
}
const editor = () => document.querySelector('textarea')!;

it('signs a new letter below the caret and drops it unasked if nothing was written', async () => {
    const question = vi.fn(() => true);
    vi.stubGlobal('confirm', question);
    await openWindow();

    await click('New email');

    expect([editor().value, editor().selectionStart]).toEqual(['\n\nAnna\nSales', 0]);
    await click('Close draft');
    expect(question).not.toHaveBeenCalled();
});

it('signs a reply too', async () => {
    await openWindow();
    await act(async () => document.querySelector<HTMLButtonElement>('.mail-row')!.click());

    await click('Reply');

    expect(editor().value).toBe('\n\nAnna\nSales');
});

it('asks for words of your own before a signed reply goes', async () => {
    await openWindow();
    const send = vi.spyOn(api, 'mailSend');
    await act(async () => document.querySelector<HTMLButtonElement>('.mail-row')!.click());
    await click('Reply');

    await click('Send');

    expect(send).not.toHaveBeenCalled();
    expect(document.querySelector('[role=alert]')!.textContent).toBe('Write the message.');
});

it('edits the signature in the settings while mail is on', async () => {
    const change = vi.fn();
    const settings = {
        mailEnabled: true,
        mailMarkRead: true,
        mailNotify: true,
        mailTray: true,
        mailSignature: '',
    };
    await render(h(MailPreferences, { settings, en: true, onChange: change }));

    await typeText(editor(), 'Anna');

    expect(change).toHaveBeenLastCalledWith({ mailSignature: 'Anna' });
});
