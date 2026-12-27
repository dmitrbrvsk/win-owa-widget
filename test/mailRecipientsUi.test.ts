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

async function writeTo(to: string, cc = '') {
    await setup();
    await click('New email');
    const [toField, ccField, subject] = inputs();
    await typeText(toField, to);
    await typeText(ccField, cc);
    await typeText(subject, 'Hello');
    await typeText(comment(), 'Hi');
    await click('Send');
}
const problem = () => document.querySelector('.mail-compose [role=alert]')?.textContent;

it('takes addresses pasted the way Outlook copies them', async () => {
    await writeTo(
        'Петров, Иван <ivan@example.com>; "Анна" <anna@example.com>',
        '<petr@example.com>',
    );
    expect(api.mailSend).toHaveBeenCalledExactlyOnceWith('work', {
        kind: 'new',
        to: ['ivan@example.com', 'anna@example.com'],
        cc: ['petr@example.com'],
        subject: 'Hello',
        body: 'Hi',
    });
});

it.each([
    ['ivan@example', 'ivan@example'],
    ['ivan@example.com, anna.example.com', 'anna.example.com'],
    ['Иван <ivan@>', 'ivan@'],
])('names the wrong address in %s instead of sending', async (to, wrong) => {
    await writeTo(to);
    expect(api.mailSend).not.toHaveBeenCalled();
    expect(problem()).toBe(`Not an e-mail address: ${wrong}`);
});

it('says how many people one letter may reach', async () => {
    await writeTo(Array.from({ length: 21 }, (_, i) => `p${i}@example.com`).join(', '));
    expect(api.mailSend).not.toHaveBeenCalled();
    expect(problem()).toBe('No more than 20 recipients');
});

it.each([
    [false, 1],
    [true, 0],
])('asks before closing a draft that has only a recipient (answer %s)', async (answer, left) => {
    await setup();
    await click('New email');
    await typeText(inputs()[0], 'a@example.com');
    const confirm = vi.fn(() => answer);
    vi.stubGlobal('confirm', confirm);

    await click('Close draft');

    expect(confirm).toHaveBeenCalledExactlyOnceWith('Discard the unsent draft?');
    expect(document.querySelectorAll('.mail-compose')).toHaveLength(left);
});
