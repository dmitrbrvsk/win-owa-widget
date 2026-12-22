import { expect, it } from 'vitest';

import { OwaError } from '../src/main/owa/errors';

import { batch, mailbox, response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

it.each([429, 503])('stops immediately on HTTP %i with Retry-After', async (status) => {
    const { client, send, service } = mailbox();
    const busy = new OwaError('server', 'Busy', status, undefined, Date.now() + 60_000);
    send.mockRejectedValueOnce(busy);

    const result = client.folders();

    await expect(result).rejects.toBe(busy);
    expect(service).not.toHaveBeenCalled();
});

it('stops the fallback on a throttled system folder even after a successful row', async () => {
    const { client, send, service, success, folders } = mailbox();
    send.mockResolvedValueOnce(response({}));
    const busy = new OwaError('server', 'Busy', 429);
    service
        .mockResolvedValueOnce(batch({ ...success, Folders: [folders[0]] }))
        .mockRejectedValueOnce(busy);

    const result = client.folders();

    await expect(result).rejects.toBe(busy);
    expect(service).toHaveBeenCalledTimes(2);
});

it.each([{ Header: {} }, { Body: {} }, { Body: { Conversations: {} } }])(
    'rejects a malformed conversation page %j',
    async (data) => {
        const { client, service } = mailbox();
        service.mockResolvedValueOnce(response(data));

        const page = client.conversations('inbox', undefined, false, 1);

        await expect(page).rejects.toMatchObject({ kind: 'server' });
    },
);

it('allows a genuine empty inbox', async () => {
    const { client, service } = mailbox();
    service.mockResolvedValueOnce(response({ Body: { Conversations: [] } }));

    const page = await client.conversations('inbox', undefined, false, 1);

    expect(page.conversations).toEqual([]);
});

it('rejects missing search results and releases the session', async () => {
    const { client, service, success } = mailbox();
    service.mockResolvedValueOnce(batch(success)).mockResolvedValueOnce(response({ Body: {} }));

    const result = client.search({ text: 'budget', from: [] }, 0, 3);

    await expect(result).rejects.toMatchObject({ kind: 'server' });
    expect(service.mock.calls.at(-1)?.[0]).toBe('EndSearchSession');
});

it.each(['Body', 'NormalizedBody', 'UniqueBody'])(
    'propagates %s truncation and separates adjacent table values',
    async (key) => {
        const { call, fake } = await setup();
        Object.assign(fake.message, {
            Body: undefined,
            [key]: {
                Value: '<table><tr><th>Plan</th><th>Actual</th></tr><tr><td>100</td><td>200</td></tr></table>',
                BodyType: 'HTML',
                IsTruncated: true,
            },
        });
        const page = await call('list_mail');
        const [row] = page.threads as Array<{ thread_id: string }>;

        const thread = await call('get_mail_thread', { thread_id: row.thread_id });
        const [item] = thread.messages as Array<{ message_id: string }>;
        const message = await call('get_mail_message', { message_id: item.message_id });

        const expected = { text: 'Plan\tActual\n\n100\t200', text_truncated: true };
        expect(item).toMatchObject(expected);
        expect(message).toMatchObject(expected);
    },
);

it('reports a truncated body even if Exchange omitted all its text', async () => {
    const { call, fake } = await setup();
    Object.assign(fake.message.Body, { IsTruncated: true, Value: '' });
    const page = await call('list_mail');
    const [row] = page.threads as Array<{ thread_id: string }>;

    const thread = await call('get_mail_thread', { thread_id: row.thread_id });

    expect(thread.messages).toMatchObject([{ text: '', text_truncated: true }]);
});

it('does not present a completely failed folder fallback as an empty mailbox', async () => {
    const { client, send, service } = mailbox();
    send.mockResolvedValueOnce(response({}));
    service.mockResolvedValue(batch({ ResponseClass: 'Error' }));

    const result = client.folders();

    await expect(result).rejects.toMatchObject({ kind: 'server' });
});
