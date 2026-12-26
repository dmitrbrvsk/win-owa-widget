import { expect, it, vi } from 'vitest';

import { MailTools } from '../src/main/mcp/toolsMail';

import { context, deps, mailAccess } from './mcpMailEnv';

it('reports my last outgoing message only until a newer incoming answer exists', async () => {
    const api = deps();
    const page = await api.conversations('sentitems', undefined, false, 1);
    const thread = await api.thread('conv-1', 10);
    const sent = new Date(Date.now() - 2 * 86_400_000).toISOString();
    page.conversations[0].lastDelivery = sent;
    const m = thread.messages[0];
    m.sent = sent;
    m.to = [{ name: 'Bob', email: 'bob@example.test' }];
    vi.mocked(api.conversations).mockResolvedValue(page);
    vi.mocked(api.thread).mockResolvedValue(thread);
    const tools = new MailTools(api);
    const ctx = context();
    const result = await tools.handle('find_unanswered_requests', {}, ctx);
    expect(result?.candidates).toMatchObject([{ age_days: 2, recipients: ['bob@example.test'] }]);
    expect(JSON.stringify(result)).not.toContain('msg-1');
    thread.messages.push({ ...m, ref: { id: 'reply' }, sent: new Date().toISOString() });
    expect((await tools.handle('find_unanswered_requests', {}, ctx))?.candidates).toEqual([]);
});
it('refuses to inspect sent items without mail read access', async () => {
    const api = deps();
    await expect(
        new MailTools(api).handle(
            'find_unanswered_requests',
            {},
            context(mailAccess({ allowMailRead: false })),
        ),
    ).rejects.toMatchObject({ code: 'setting_disabled' });
    expect(api.conversations).not.toHaveBeenCalled();
});
