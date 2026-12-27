import { afterEach, expect, it, vi } from 'vitest';

import { MAIL_STALE } from '../src/shared/mail';

import { fixture, message } from './mailSessionFixture';

afterEach(() => vi.useRealTimers());

async function listed() {
    vi.useFakeTimers();
    const f = fixture();
    f.backend.list = vi.fn(async () => ({ messages: [{ ...message, id: 'talk' }] }));
    f.backend.thread = vi.fn(async () => ({ messages: [message] }));
    await f.session.list('owner-a', 'inbox', '', undefined, 'unread');
    return () => f.session.thread('owner-a', 'talk');
}

it('reads again a conversation the window opened, however long it stayed open', async () => {
    const read = await listed();
    await read();
    vi.advanceTimersByTime(600_000);

    await expect(read()).resolves.toMatchObject({ messages: [message] });
});

it('forgets a conversation nobody opened', async () => {
    const read = await listed();
    vi.advanceTimersByTime(600_000);

    await expect(read()).rejects.toThrow(MAIL_STALE);
});
