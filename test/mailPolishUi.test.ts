// @vitest-environment jsdom
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { type MailApi, type MailMessage } from '../src/shared/mail';

import { letter, open, renderThreads, rows, type ThreadApi } from './mailThreadFixture';
import { click, typeText } from './uiWidget';

const api = vi.hoisted(() => ({}) as Record<keyof MailApi, ReturnType<typeof vi.fn>>);
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

const older = (id: string) => letter(id, { received: '2027-01-10T09:00:00Z' });

async function setup(threads: Record<string, MailMessage[]> = {}) {
    await renderThreads(
        api satisfies ThreadApi,
        {
            first: [letter('first-1')],
            second: [older('second-old'), letter('second-new')],
            third: [letter('third-1')],
            ...threads,
        },
        { mailMarkRead: false },
    );
}

async function press(code: string) {
    await act(async () => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    });
}

const selected = () =>
    rows().find((row) => row.getAttribute('aria-pressed') === 'true')?.textContent;
const articleButton = (label: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('.mail-thread article button')).find(
        (item) => item.textContent === label || item.getAttribute('aria-label') === label,
    )!;
const search = () => document.querySelector<HTMLInputElement>('input[type=search]')!;

it('opens the message that became newest after the newest one is deleted', async () => {
    await setup();
    await open('second');
    await act(async () => articleButton('Delete').click());
    expect(document.querySelectorAll('.mail-thread article')).toHaveLength(1);
    expect(document.querySelector('.mail-collapsed')).toBeNull();
});

it.each([
    ['ArrowDown', 'third'],
    ['ArrowUp', 'first'],
])('goes on with %s from where the deleted row was', async (code, next) => {
    await setup();
    await open('second');
    await press('Delete');
    await press(code);
    expect(selected()).toContain(next);
});

it('keeps the undo button after an undo that failed', async () => {
    await setup();
    await open('first');
    await press('Delete');
    api.mailUndo.mockRejectedValueOnce(new Error('Offline'));
    await click('Undo');
    expect(document.querySelector('[role=alert]')?.textContent).toContain('Offline');
    await click('Undo');
    expect(api.mailUndo).toHaveBeenCalledTimes(2);
});

it('says that not every recipient is listed', async () => {
    await setup({ first: [letter('crowd', { recipientsIncomplete: true })] });
    await open('first');
    await act(async () => articleButton('Reply all').click());
    expect(document.querySelector('.mail-compose')?.textContent).toContain('Not all recipients');
});

it('asks for a comment in a reply but not in a forward', async () => {
    await setup();
    await open('first');
    await press('KeyF');
    expect(document.querySelector('textarea')!.required).toBe(false);
    await click('Close draft');
    await press('KeyR');
    expect(document.querySelector('textarea')!.required).toBe(true);
});

it('answers the newest letter that is not a draft with the keys', async () => {
    await setup({ first: [older('received'), letter('unsent', { isDraft: true })] });
    await open('first');
    await press('KeyR');
    expect(document.querySelector('.mail-compose')?.textContent).toContain('received');
});

it('clears the search field on choosing the current folder again', async () => {
    await setup();
    await typeText(search(), 'budget');
    await click('Search');
    await act(async () =>
        document.querySelector<HTMLButtonElement>('.mail-folders button[aria-current]')!.click(),
    );
    expect(search().value).toBe('');
});
