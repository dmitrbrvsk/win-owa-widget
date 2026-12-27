// @vitest-environment jsdom
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { mailMock } from '../src/renderer/mail-mock';
import { type MailApi, type MailMessage } from '../src/shared/mail';

import { letter, open, renderThreads, type ThreadApi } from './mailThreadFixture';
import { click, snapshot, typeText } from './uiWidget';

const api = vi.hoisted(() => ({}) as Record<keyof MailApi, ReturnType<typeof vi.fn>>);
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

const addressed: Partial<MailMessage> = {
    to: [{ name: 'Мария', address: 'maria@example.com' }],
    cc: [{ name: '', address: 'petr@example.com' }],
};

async function setup(patch = addressed) {
    await renderThreads(
        api satisfies ThreadApi,
        { first: [letter('first-1', patch)] },
        { mailMarkRead: false },
    );
    api.mailSend = vi.fn(async () => ({ status: 'sent' }));
}

const article = () => document.querySelector('.mail-thread article')!.textContent;
const inputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('.mail-compose input'));
const comment = () => document.querySelector('textarea')!;
const forward = async () =>
    act(async () =>
        Array.from(document.querySelectorAll<HTMLButtonElement>('.mail-replies button'))
            .find((item) => item.textContent === 'Forward')!
            .click(),
    );

it('shows who the letter was sent and copied to', async () => {
    await setup();
    await open('first');
    expect(article()).toContain('To: Мария');
    expect(article()).toContain('Cc: petr@example.com');
    expect(article()).not.toContain('Not all recipients');
});

it('says so when the recipients of a letter are not all shown', async () => {
    await setup({ ...addressed, recipientsIncomplete: true });
    await open('first');
    expect(article()).toContain('Not all recipients are shown');
});

it('sends a new letter with a copy', async () => {
    await setup();
    await click('New email');
    const [to, cc, subject] = inputs();
    await typeText(to, 'a@example.com');
    await typeText(cc, 'b@example.com; c@example.com');
    await typeText(subject, 'Hello');
    await typeText(comment(), 'Hi');
    await click('Send');
    expect(api.mailSend).toHaveBeenCalledExactlyOnceWith('work', {
        kind: 'new',
        to: ['a@example.com'],
        cc: ['b@example.com', 'c@example.com'],
        subject: 'Hello',
        body: 'Hi',
    });
});

it('sends a hidden copy once it is asked for', async () => {
    await setup();
    await click('New email');
    expect(inputs()).toHaveLength(3);

    await click('Add Bcc');
    const [to, , bcc, subject] = inputs();
    await typeText(to, 'a@example.com');
    await typeText(bcc, 'b@example.com');
    await typeText(subject, 'Hello');
    await typeText(comment(), 'Hi');
    await click('Send');

    expect(api.mailSend).toHaveBeenCalledExactlyOnceWith('work', {
        kind: 'new',
        to: ['a@example.com'],
        bcc: ['b@example.com'],
        subject: 'Hello',
        body: 'Hi',
    });
});

it('forwards a letter with a copy', async () => {
    await setup();
    await open('first');
    await forward();
    const [to, cc] = inputs();
    await typeText(to, 'a@example.com');
    await typeText(cc, 'b@example.com');
    await click('Send');
    expect(api.mailSend).toHaveBeenCalledExactlyOnceWith('work', {
        kind: 'forward',
        replyToId: 'first-1',
        to: ['a@example.com'],
        cc: ['b@example.com'],
        body: '',
    });
});

it('names the copy in the demo confirmation', async () => {
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await mailMock(() => snap).mailSend('work', {
        kind: 'new',
        to: ['a@example.com'],
        cc: ['b@example.com'],
        subject: 'Hello',
        body: 'Hi',
    });
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('b@example.com'));
});
