import { expect, it } from 'vitest';

import { mailAccess } from './mcpMailEnv';
import { setup } from './mcpMailSession';

async function profiles() {
    const session = await setup();
    const { ctx } = session;
    ctx.view.allowedAccounts = new Set(['personal-id', 'work-id']);
    ctx.view.primaryAccountId = 'work-id';
    return session;
}

it('lists temporary mail account references, defaults reads to the primary account and disambiguates new mail', async () => {
    // Arrange
    const { sdk, call, handle, confirm } = await profiles();
    const draft = { kind: 'new', to: ['a@example.test'], subject: 'Plan', body: 'Hi' };
    // Act
    const status = await sdk.exchange('tools/call', { name: 'get_status', arguments: {} });
    const first = await call('list_mail');
    const refused = await call('prepare_mail', draft, true);
    const sent = await call('prepare_mail', { ...draft, account_id: first.account_id });
    // Assert
    expect(status.result).toMatchObject({
        structuredContent: {
            mail_accounts: [{ primary: false }, { account_id: first.account_id, primary: true }],
        },
    });
    expect(handle).toHaveBeenCalled();
    expect(first.account_id).toEqual(expect.any(String));
    expect(first.metadata).toMatchObject({ dataScope: 'mail' });
    expect(JSON.stringify({ status, first })).not.toMatch(/personal-id|work-id/);
    expect(refused.error_code).toBe('invalid_argument');
    expect(sent.sent).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
});

it('binds follow-up actions to the original mailbox even when permissions and the primary account differ', async () => {
    // Arrange
    const { ctx, call, confirm } = await profiles();
    ctx.accessFor = (id) => mailAccess({ allowMailRead: id === 'work-id' });
    const page = await call('list_mail');
    const [row] = page.threads as Array<{ thread_id: string }>;
    const { messages } = await call('get_mail_thread', { thread_id: row.thread_id });
    const [message] = messages as Array<{ message_id: string }>;
    const draft = { kind: 'reply', message_id: message.message_id, body: 'Thanks' };
    ctx.view.primaryAccountId = 'personal-id';
    // Act
    const sent = await call('prepare_mail', draft);
    const marked = await call('set_mail_read', { thread_ids: [row.thread_id], read: true });
    const mismatch = await call('prepare_mail', { ...draft, account_id: 'personal-id' }, true);
    // Assert
    expect(sent.sent).toBe(true);
    expect(marked.updated).toBe(1);
    expect(mismatch.error_code).toBe('not_found');
    expect(confirm).toHaveBeenCalledTimes(2);
});

it('explains how to reacquire an attachment reference in a new session', async () => {
    // Arrange
    const first = await setup();
    const [row] = (await first.call('list_mail')).threads as Array<{ thread_id: string }>;
    const { messages } = await first.call('get_mail_thread', { thread_id: row.thread_id });
    const [item] = messages as Array<{ attachments: Array<{ attachment_id: string }> }>;
    first.bridge.close();
    const second = await setup();
    // Act
    const error = await second.call(
        'get_mail_attachment',
        { attachment_id: item.attachments[0].attachment_id },
        true,
    );
    // Assert
    expect(error.error_code).toBe('not_found');
    expect(error.message).toContain('get_mail_thread');
    expect(second.fake.send).not.toHaveBeenCalled();
});
