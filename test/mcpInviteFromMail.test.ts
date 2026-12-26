import { expect, it, vi } from 'vitest';

import { inviteFromMail } from '../src/main/mcp/inviteFromMail';
import { MailHandles } from '../src/main/mcp/mailHandles';
import { messageHandle } from '../src/main/mcp/mailMessages';

import { context, deps, mailAccess } from './mcpMailEnv';

it('invites visible correspondents only and keeps mail content private by default', async () => {
    const api = deps();
    const message = (await api.thread('conv-1', 1)).messages[0];
    message.to = [{ name: 'Owner', email: 'me@example.test' }];
    message.cc = [{ name: 'Cc', email: 'cc@example.test' }];
    message.bcc = [{ name: 'Private', email: 'hidden@example.test' }];
    api.ownEmail = async () => 'ME@example.test';
    api.message = async () => message;
    api.invite = vi.fn(async () => ({ created: true }));
    const handles = new MailHandles();
    const messageId = handles.put(undefined, 'message', messageHandle(message));
    const args = {
        message_id: messageId,
        start: '2027-01-05T10:00:00Z',
        end: '2027-01-05T11:00:00Z',
    };
    const ctx = context(mailAccess({ allowCreate: true }));
    const preview = await inviteFromMail({ ...args, preview: true }, ctx, api, handles);
    expect(preview).toMatchObject({
        created: false,
        plan: { required: ['alice@example.test'], optional: ['cc@example.test'], agenda: '' },
    });
    expect(api.invite).not.toHaveBeenCalled();
    await inviteFromMail(args, ctx, api, handles);
    expect(api.invite).toHaveBeenCalledTimes(1);
    message.hiddenRecipientCount = 1;
    await expect(inviteFromMail(args, ctx, api, handles)).rejects.toMatchObject({
        code: 'unavailable',
    });
    expect(api.invite).toHaveBeenCalledTimes(1);
});
