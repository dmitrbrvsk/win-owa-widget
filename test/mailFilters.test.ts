import { expect, it, vi } from 'vitest';

import { findConversationPayload } from '../src/main/owa/mail-payloads';
import { DemoMailbox } from '../src/shared/mail-demo';

import { fixture } from './mailSessionFixture';

it.each([
    ['unread', 'Unread'],
    ['attachments', 'HasAttachment'],
    ['flagged', 'Flagged'],
] as const)('asks Exchange for the %s conversations only', (filter, view) =>
    expect(findConversationPayload('inbox', undefined, filter, 10, 'UTC').Body.ViewFilter).toBe(
        view,
    ),
);

it('binds a page to its filter and takes no filter it does not know', async () => {
    const { session, backend } = fixture();
    const list = vi.fn(async () => ({ messages: [], cursor: 'next' }));
    backend.list = list;

    await session.list('owner-a', 'inbox', '', undefined, 'flagged');

    expect(list).toHaveBeenLastCalledWith('inbox', '', undefined, 'flagged');
    await expect(session.list('owner-a', 'inbox', '', 'next', 'unread')).rejects.toThrow(
        'Invalid page',
    );
    await expect(session.list('owner-a', 'inbox', '', undefined, 'junk')).rejects.toThrow(
        'Invalid filter',
    );
    // Exchange search has no view filter: showing its results as filtered would mislead.
    await expect(session.list('owner-a', 'inbox', 'plan', undefined, 'unread')).rejects.toThrow(
        'Invalid filter',
    );
});

it.each([
    ['unread', ['demo-mail-1']],
    ['attachments', ['demo-mail-2']],
    ['flagged', []],
] as const)('filters the demo mailbox the same way: %s', (filter, ids) =>
    expect(new DemoMailbox().list('inbox', '', filter).messages.map((m) => m.id)).toEqual(ids),
);
