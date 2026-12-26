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
        cc: ['copy@example.test'],
        subject: 'Next',
        body: 'Hello',
        send_at: new Date(Date.now() + 3_600_000).toISOString(),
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
it('lists the local queue with session handles and cancels exactly one waiting message', async () => {
    const { box, tools, letter, ctx, api } = setup();
    await tools.handle('schedule_mail', letter, ctx);
    const data = await tools.handle('get_outbox', {}, ctx);
    const [item] = data?.items as Array<{ outbox_id: string }>;
    expect(item).toMatchObject({ cc: letter.cc, recipient_count: 2 });
    expect(item.outbox_id).not.toEqual(box.list()[0].id);
    await expect(
        tools.handle('cancel_scheduled_mail', { outbox_id: box.list()[0].id }, ctx),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(
        await tools.handle('cancel_scheduled_mail', { outbox_id: item.outbox_id }, ctx),
    ).toMatchObject({ cancelled: true });
    expect(box.list()).toEqual([]);
    expect(api.approve).toHaveBeenLastCalledWith(
        expect.objectContaining({
            action: 'unschedule',
            topics: [letter.subject, letter.send_at, ...letter.to, 'Cc: copy@example.test'],
        }),
        undefined,
        expect.any(Function),
    );
});
it('does not claim cancellation if the scheduled item left the queue during consent', async () => {
    const { box, tools, letter, ctx, api } = setup();
    const result = await tools.handle('schedule_mail', letter, ctx);
    vi.mocked(api.approve).mockImplementation(async () => {
        box.cancel(box.list()[0].id);
    });
    await expect(
        tools.handle('cancel_scheduled_mail', { outbox_id: result?.outbox_id }, ctx),
    ).rejects.toMatchObject({ code: 'unavailable' });
});
