// @vitest-environment jsdom
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { type MailApi, type MailTarget } from '../src/shared/mail';

import { letter, renderThreads, type ThreadApi } from './mailThreadFixture';
import { click, typeText } from './uiWidget';

const api = vi.hoisted(() => ({}) as Record<keyof MailApi, ReturnType<typeof vi.fn>>);
vi.mock('../src/renderer/api', () => ({ api }));

let targeted: () => void;
const notice = 'The letter opens after you close the draft';

async function setup(target: MailTarget | null) {
    api.mailTarget = vi.fn().mockResolvedValueOnce(target).mockResolvedValue(null);
    api.onMailTarget = vi.fn((callback: () => void) => {
        targeted = callback;
        return () => {};
    });
    Object.assign(api, { selectAccount: vi.fn(async () => {}) });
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
