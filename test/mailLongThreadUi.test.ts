// @vitest-environment jsdom
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { type MailApi } from '../src/shared/mail';

import { letter, open, renderThreads, rows, type ThreadApi } from './mailThreadFixture';
import { click } from './uiWidget';

const api = vi.hoisted(() => ({}) as Record<keyof MailApi, ReturnType<typeof vi.fn>>);
vi.mock('../src/renderer/api', () => ({ api }));

const latestOf = (...ids: string[]) => ({ messages: ids.map((id) => letter(id)), hasOlder: true });
const body = () => document.querySelector('.mail-thread .mail-body')?.textContent;
const setup = (mailMarkRead: boolean) =>
    renderThreads(api satisfies ThreadApi, { long: [letter('unused')] }, { mailMarkRead });

it('shows the older messages of a longer conversation after deleting the latest', async () => {
    await setup(false);
    api.mailThread
        .mockResolvedValueOnce(latestOf('new-1', 'new-2'))
        .mockResolvedValue({ messages: [letter('old-1')] });
    await open('long');
    await click('Delete');
    expect(api.mailChange).toHaveBeenCalledExactlyOnceWith(
        'work',
        ['new-1', 'new-2'],
        'move',
        'deleteditems',
    );
    expect(rows()).toHaveLength(1);
    expect(body()).toBe('Body of old-1');
});

it('leaves the row of a longer conversation to the server after marking what was read', async () => {
    vi.useFakeTimers();
    await setup(true);
    api.mailThread.mockResolvedValue(latestOf('new-1'));
    await open('long');
    await act(async () => vi.advanceTimersByTimeAsync(1100));
    expect(api.mailSeen).toHaveBeenCalledExactlyOnceWith('work', ['new-1']);
    expect(rows()[0].classList).toContain('unread');
    expect(api.mailList).toHaveBeenCalledTimes(2);
});

it('keeps a longer conversation open when reading it drops it from the list', async () => {
    vi.useFakeTimers();
    await setup(true);
    api.mailThread.mockResolvedValue(latestOf('new-1'));
    await open('long');
    // As under the "Unread" filter: a conversation that was read is no longer listed.
    api.mailList.mockResolvedValue({ messages: [] });
    await act(async () => vi.advanceTimersByTimeAsync(1100));
    expect(body()).toBe('Body of new-1');
});
