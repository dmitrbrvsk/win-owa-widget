import { expect, it, vi } from 'vitest';
import { MailTools } from '../src/main/mcp/toolsMail';
import { Outbox } from '../src/main/outbox';
import { context, deps, mailAccess } from './mcpMailEnv';

function setup() {
    const api = deps();
    const box = new Outbox([], vi.fn());
    api.outbox = () => box;
    const ctx = context(mailAccess({ allowMailOutbox: true }));
    const tools = new MailTools(api);
    const letter = {
        to: ['alice@example.test'],
        subject: 'Next',
        body: 'Hello',
        send_at: new Date(Date.now() + 3600000).toISOString(),
    };
    return { api, box, ctx, tools, letter };
}
it('queues only after native approval and avoids immediate sending', async () => {
    const { api, box, tools, letter, ctx } = setup();
    vi.mocked(api.approve).mockImplementation(async () => {
        expect(box.list()).toEqual([]);
    });
    const result = await tools.handle('schedule_mail', letter, ctx);
    expect(result).toMatchObject({ scheduled: true, sent: false, due: letter.send_at });
    expect(box.list()).toHaveLength(1);
    expect(result?.outbox_id).not.toBe(box.list()[0].id);
    expect(api.send).not.toHaveBeenCalled();
});
it('refuses elapsed times and a change of queue during review', async () => {
    const { api, box, tools, letter, ctx } = setup();
    await expect(
        tools.handle('schedule_mail', { ...letter, send_at: new Date().toISOString() }, ctx),
    ).rejects.toMatchObject({ code: 'invalid_argument' });
    vi.mocked(api.approve).mockImplementation(async () => {
        api.outbox = () => new Outbox([], vi.fn());
    });
    await expect(tools.handle('schedule_mail', letter, ctx)).rejects.toMatchObject({
        code: 'unavailable',
    });
    expect(box.list()).toEqual([]);
});
