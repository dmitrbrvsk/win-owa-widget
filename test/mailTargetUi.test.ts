// @vitest-environment jsdom
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { type MailApi } from '../src/shared/mail';
import { type MailTarget } from '../src/shared/mail-target';

import { letter, open, renderThreads, type ThreadApi } from './mailThreadFixture';
import { click, typeText } from './uiWidget';

const api = vi.hoisted(() => ({}) as Record<keyof MailApi, ReturnType<typeof vi.fn>>);
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

let targeted: () => void;
let changed: (accountId?: string) => void;
const notice = 'The letter opens after you close the draft';

async function setup(target: MailTarget | null) {
    api.mailTarget = vi.fn().mockResolvedValueOnce(target).mockResolvedValue(null);
    api.onMailTarget = vi.fn((callback: () => void) => {
        targeted = callback;
        return () => {};
    });
    Object.assign(api, { selectAccount: vi.fn(async () => {}) });
    api.onMailChanged = vi.fn((callback: (accountId?: string) => void) => {
        changed = callback;
        return () => {};
    });
    await renderThreads(
        api satisfies ThreadApi,
        { first: [letter('first-1')], far: [letter('far-1')] },
        { mailMarkRead: false, listed: ['first'] },
    );
}
const thread = () => document.querySelector('.mail-thread')?.textContent ?? '';

it('opens the conversation it was asked for, listed or not', async () => {
    await setup({ conversation: 'far' });
    expect(api.mailThread).toHaveBeenCalledWith('work', 'far');
    expect(thread()).toContain('Body of far-1');
});

it('switches to the account of the letter first', async () => {
    await setup({ accountId: 'other' });
    expect((api as unknown as { selectAccount: () => void }).selectAccount).toHaveBeenCalledWith(
        'other',
    );
    expect(api.mailThread).not.toHaveBeenCalled();
});

it('starts the letter it was asked to write, and drops it unasked if untouched', async () => {
    const question = vi.fn(() => true);
    vi.stubGlobal('confirm', question);
    await setup({
        compose: { to: ['a@x.com'], cc: ['b@x.com'], subject: 'Design review', left: 3 },
    });

    const form = document.querySelector('.mail-compose')!;
    expect(Array.from(form.querySelectorAll('.chip'), (chip) => chip.textContent)).toEqual([
        'a@x.com',
        'b@x.com',
    ]);
    expect(form.querySelector<HTMLInputElement>('input[maxlength="200"]')?.value).toBe(
        'Design review',
    );
    expect(form.textContent).toContain('3 more people were not added');

    await click('Close draft');
    expect(question).not.toHaveBeenCalled();
    expect(document.querySelector('.mail-compose')).toBeNull();
});

it('keeps a typed draft and opens the letter after it is closed', async () => {
    vi.stubGlobal(
        'confirm',
        vi.fn(() => true),
    );
    await setup(null);
    await click('New email');
    await typeText(document.querySelector('textarea')!, 'draft');
    api.mailTarget.mockResolvedValueOnce({ conversation: 'far' });
    await act(async () => targeted());
    expect(api.mailTarget).toHaveBeenCalledTimes(1);
    expect(document.querySelector('textarea')!.value).toBe('draft');
    expect(document.body.textContent).toContain(notice);
    await click('Close draft');
    expect(thread()).toContain('Body of far-1');
    expect(document.body.textContent).not.toContain(notice);
});

it('reads the list again when the check found news for this account', async () => {
    await setup(null);
    vi.useFakeTimers();
    await act(async () => changed('work'));
    expect(api.mailList).toHaveBeenCalledTimes(2);
    // Folder counts are read once a run of changes has settled.
    await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
    });
    expect(api.mailFolders).toHaveBeenCalledTimes(2);
    await act(async () => changed('other'));
    expect(api.mailList).toHaveBeenCalledTimes(2);
});

it('keeps the open conversation when news push it off the list', async () => {
    await setup(null);
    await open('first');
    api.mailList.mockResolvedValue({ messages: [] });
    await act(async () => changed('work'));
    expect(thread()).toContain('Body of first-1');
});

it('closes a conversation opened from outside once it is deleted', async () => {
    await setup({ conversation: 'first' });
    await click('Delete');
    expect(document.querySelector('.mail-empty')).not.toBeNull();
});

it('does not bring a deleted conversation back when news arrive', async () => {
    await setup(null);
    await open('first');
    await click('Delete');
    api.mailList.mockResolvedValue({ messages: [] });
    await act(async () => changed('work'));
    expect(document.querySelector('.mail-empty')).not.toBeNull();
});
