import { expect, it } from 'vitest';

import { callBridge } from '../src/mcp/bridge-client';
import { mailSchemas } from '../src/mcp/mail-tool-schemas';

import { batch, response } from './mcpMailExchange';
import { setup } from './mcpMailSession';
import { connect } from './mcpStdioSession';

type Session = Awaited<ReturnType<typeof setup>>;
async function first(s: Session, folder = 'inbox') {
    const { threads } = await s.call('list_mail', { folder });
    return (threads as Array<{ thread_id: string }>)[0].thread_id;
}
async function fromSummary(s: Session) {
    const id = await first(s);
    const { fake } = s;
    const short = {
        ...fake.message,
        HasAttachments: true,
        Attachments: undefined,
        CcRecipients: undefined,
    };
    fake.service.mockResolvedValueOnce(
        batch({
            ...fake.success,
            Conversation: {
                ConversationNodes: [{ Items: [short] }],
                TotalConversationNodesCount: 1,
            },
        }),
    );
    const { messages } = await s.call('get_mail_thread', { thread_id: id });
    return (messages as Array<{ message_id: string }>)[0].message_id;
}
const draft = { kind: 'new', subject: 'Plan', to: ['a@example.test'], body: 'OK' };

it.each(['reply', 'reply_all', 'forward'])(
    'refreshes the same source before %s approval',
    async (kind) => {
        // Arrange
        const s = await setup();
        const id = await fromSummary(s);
        Object.assign(s.fake.message, { ReplyTo: [{ EmailAddress: 'team@example.test' }] });
        // Act
        await s.call('prepare_mail', {
            message_id: id,
            kind,
            body: 'Thanks',
            ...(kind === 'forward' && { to: draft.to }),
        });
        // Assert
        const { detail } = s.confirm.mock.calls[0][0];
        expect(s.fake.service.mock.calls.at(-1)?.[0]).toBe('GetItem');
        if (kind === 'forward') expect(detail).toContain('отчёт.csv');
        else expect(detail).toContain('team@example.test');
        if (kind === 'reply_all') expect(detail).toContain('bob@example.test');
        if (kind === 'reply')
            expect(s.fake.ewsSend.mock.calls[0][0]).toContain('team@example.test');
        expect(detail).not.toContain('hidden@example.test');
    },
);

it.each([
    { HasAttachments: true, Attachments: [] },
    { ItemId: { Id: 'private-item', ChangeKey: 'changed' } },
    { ConversationId: { Id: 'changed' } },
    { Attachments: [{ Name: 'missing' }] },
])('stops a forward with incomplete or changed source %#', async (patch) => {
    // Arrange
    const s = await setup();
    const id = await fromSummary(s);
    Object.assign(s.fake.message, patch);
    // Act
    const result = await s.call(
        'prepare_mail',
        { message_id: id, kind: 'forward', to: draft.to, body: 'Read this' },
        true,
    );
    // Assert
    expect(result.error_code).toBe('unavailable');
    expect(s.confirm).not.toHaveBeenCalled();
    expect(s.fake.ewsSend).not.toHaveBeenCalled();
});

it('identifies same-subject messages and distinguishes a cancellation from disabled access', async () => {
    // Arrange
    const s = await setup();
    const id = await first(s);
    s.confirm.mockResolvedValue(false);
    const args = { name: 'move_mail', arguments: { thread_ids: [id], folder: 'archive' } };
    // Act
    const cancelled = await s.sdk.exchange('tools/call', args);
    Object.assign(s.fake.conversation, { SenderSMTPAddress: 'eve@example.test' });
    const other = await first(s);
    await s.call('move_mail', { thread_ids: [other], folder: 'archive' }, true);
    s.ctx.access.allowMailArrange = false;
    const denied = await s.sdk.exchange('tools/call', args);
    // Assert
    const { detail } = s.confirm.mock.calls[0][0];
    expect(detail).toContain('alice@example.test');
    expect(detail).toContain('inbox');
    expect(detail).toContain(s.fake.conversation.LastDeliveryTime);
    expect(cancelled.result).toMatchObject({
        structuredContent: { error_code: 'cancelled' },
        content: [{ text: 'The user cancelled the mail operation.' }],
    });
    expect(denied.result).toMatchObject({ structuredContent: { error_code: 'setting_disabled' } });
    expect(s.confirm.mock.calls[1][0].detail).toContain('eve@example.test');
    expect(s.confirm.mock.calls[1][0].detail).not.toEqual(detail);
    expect(s.confirm).toHaveBeenCalledTimes(2);
});

it('does not tell the user to check Sent Items when there was no connection', async ({
    onTestFinished,
}) => {
    // Arrange
    const sdk = await connect(callBridge, 'missing-connection.json');
    onTestFinished(() => sdk.close());
    // Act
    const answer = await sdk.exchange('tools/call', { name: 'prepare_mail', arguments: draft });
    // Assert
    expect(answer.result).toMatchObject({
        isError: true,
        structuredContent: {
            error_code: 'unavailable',
            message: 'Email not submitted. Start OWA Widget and check its MCP permissions.',
        },
    });
});

it('distinguishes explicit Exchange refusal from an ambiguous receipt', async () => {
    // Arrange
    const { fake, call } = await setup();
    fake.ewsSend.mockResolvedValueOnce(
        response(
            '<m:CreateItemResponseMessage ResponseClass="Error"><m:ResponseCode>ErrorInvalidRecipients</m:ResponseCode></m:CreateItemResponseMessage>',
        ),
    );
    // Act
    const result = await call('prepare_mail', draft, true);
    // Assert
    expect(result.error_code).toBe('send_rejected');
    expect(result.message).not.toContain('Sent Items');
    expect(fake.ewsSend).toHaveBeenCalledOnce();
});

it.each([true, false])(
    'moves drafts from their own folder with item ids present = %s',
    async (provided) => {
        // Arrange
        const s = await setup();
        Object.assign(s.fake.message, { IsDraft: true, ParentFolderId: { Id: 'drafts' } });
        if (!provided) Object.assign(s.fake.conversation, { ItemIds: undefined });
        const thread = await first(s, 'drafts');
        // Act
        const result = await s.call('move_mail', { folder: 'archive', thread_ids: [thread] });
        // Assert
        expect(result.moved).toBe(1);
        expect(s.fake.service.mock.calls.at(-1)?.[1]).toMatchObject({
            Body: { ItemIds: [{ Id: s.fake.item.Id }] },
        });
    },
);

it('uses the confirmed new change key across independently issued handles', async () => {
    // Arrange
    const s = await setup();
    const one = await first(s);
    const two = await first(s);
    // Act
    await s.call('set_mail_read', { thread_ids: [one], read: true });
    await s.call('set_mail_flag', { thread_ids: [two], flagged: true });
    // Assert
    expect(s.fake.service.mock.calls.at(-1)?.[1]).toMatchObject({
        Body: { ItemChanges: [{ ItemId: { Id: s.fake.item.Id, ChangeKey: 'private-new' } }] },
    });
});

it('accepts 255 and rejects 256 subject characters in the advertised schema', () => {
    // Arrange
    const valid = { ...draft, subject: 'a'.repeat(255) };
    // Act
    const allowed = mailSchemas.prepare_mail.safeParse(valid);
    const rejected = mailSchemas.prepare_mail.safeParse({ ...valid, subject: `${valid.subject}a` });
    // Assert
    expect(allowed.success).toBe(true);
    expect(rejected.success).toBe(false);
});
