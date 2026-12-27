// @vitest-environment jsdom
import { act, createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { Mail } from '../src/renderer/mail';
import { mailMock } from '../src/renderer/mail-mock';
import { type MailApi } from '../src/shared/mail';
import { finishRecipients, NO_RECIPIENTS } from '../src/shared/mail-recipient-input';
import { type PersonSuggestion } from '../src/shared/types';

import { click, meeting, render, snapshot, typeText } from './uiWidget';

type Api = Record<keyof MailApi | 'getFrequent' | 'resolvePeople', ReturnType<typeof vi.fn>>;
const api = vi.hoisted(() => ({}) as Api);
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

const PETR = { name: 'Пётр', email: 'p@example.com' };

async function compose(found: PersonSuggestion[] = [PETR]) {
    vi.useFakeTimers();
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    // The mail account is named apart from the selected calendar account, which the directory takes.
    snap.participantGroups.account = 'owner@example.com';
    snap.events = [{ ...meeting, organizer: 'Анна', organizerEmail: 'anna@example.com' }];
    Object.assign(
        api,
        mailMock(() => snap),
        {
            getFrequent: vi.fn(async () => ({ people: [], places: [] })),
            resolvePeople: vi.fn(async () => found),
            mailSend: vi.fn(async () => ({ status: 'sent' })),
        },
    );
    await render(createElement(Mail, { snap }));
    await click('New email');
}

const field = (label: string) =>
    Array.from(document.querySelectorAll<HTMLInputElement>('.mail-people input')).find(
        (input) => input.getAttribute('aria-label') === label,
    )!;
const options = () => Array.from(document.querySelectorAll('[role=option]'));
const alertText = () => document.querySelector('.mail-compose [role=alert]')?.textContent;

async function lookUp(label: string, text: string) {
    await act(async () => field(label).focus());
    await typeText(field(label), text);
    await act(async () => vi.advanceTimersByTimeAsync(300));
}

async function fillLetter() {
    await typeText(
        document.querySelector<HTMLInputElement>('.mail-compose input[required]')!,
        'Hi',
    );
    await typeText(document.querySelector('textarea')!, 'Text');
}

it('turns typed text into an address', () =>
    expect(finishRecipients({ ...NO_RECIPIENTS, toDraft: 'a@example.com' })).toEqual({
        to: ['a@example.com'],
        cc: [],
        bcc: [],
    }));

it('reports text that is not an address', () =>
    expect(finishRecipients({ ...NO_RECIPIENTS, toDraft: 'ivan' })).toEqual({ invalid: 'ivan' }));

it('needs a recipient', () => expect(finishRecipients(NO_RECIPIENTS)).toEqual({ empty: true }));

it('allows 20 addresses in both fields together', () => {
    const many = (count: number, box: string) =>
        Array.from({ length: count }, (_, i) => `${box}${i}@example.com`);
    expect(finishRecipients({ ...NO_RECIPIENTS, to: many(15, 'a'), cc: many(6, 'c') })).toEqual({
        tooMany: true,
    });
});

it('sends the person picked from the directory of the selected account', async () => {
    await compose();
    await lookUp('To', 'pet');
    await act(async () => {
        options()[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    await fillLetter();
    await click('Send');

    expect(api.resolvePeople).toHaveBeenCalledWith('pet', 'work');
    expect(api.mailSend).toHaveBeenCalledExactlyOnceWith('owner@example.com', {
        kind: 'new',
        to: ['p@example.com'],
        subject: 'Hi',
        body: 'Text',
    });
});

it('offers the people of the loaded meetings', async () => {
    await compose([]);
    await lookUp('To', 'ann');
    expect(options().map((option) => option.textContent)).toEqual([
        expect.stringContaining('anna@example.com'),
    ]);
});

it('does not offer for Cc an address already in To', async () => {
    await compose();
    await typeText(field('To'), 'p@example.com,');
    await lookUp('Cc', 'pet');
    expect(options()).toHaveLength(0);
});

it('keeps the letter when the text is not an address', async () => {
    await compose([]);
    await typeText(field('To'), 'ivan');
    await fillLetter();
    await click('Send');

    expect(api.mailSend).not.toHaveBeenCalled();
    expect(alertText()).toContain('ivan');
});

it('keeps a name typed before an address, also after leaving the field', async () => {
    await compose([]);
    await act(async () => field('To').focus());
    await typeText(field('To'), 'petrov a@example.com');
    await act(async () => field('To').blur());
    await fillLetter();
    await click('Send');

    expect(api.mailSend).not.toHaveBeenCalled();
    expect(field('To').value).toBe('petrov');
    expect(alertText()).toContain('petrov');
});

it('refuses a 21st address', async () => {
    await compose();
    const list = Array.from({ length: 21 }, (_, i) => `a${i}@example.com`).join(',');
    await typeText(field('To'), `${list},`);
    await fillLetter();
    await click('Send');

    expect(api.mailSend).not.toHaveBeenCalled();
    expect(document.querySelector('.mail-compose')?.textContent).toContain(
        'No more than 20 recipients',
    );
});
