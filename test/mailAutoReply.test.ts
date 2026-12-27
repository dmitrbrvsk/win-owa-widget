import { expect, it, vi } from 'vitest';

import { turnOffAutoReply } from '../src/main/mail-auto-reply';
import { type MailContext } from '../src/main/mail-backend';
import { type AutoReply } from '../src/shared/auto-reply';

const on: AutoReply = { state: 'on', message: 'Отпуск', external: false };

function context(reply = on) {
    const disableAutoReply = vi.fn(async () => {});
    const ctx = {
        label: 'me@x.com',
        check: vi.fn(),
        backend: { autoReply: async () => reply, disableAutoReply },
    } as unknown as MailContext;
    const ask = vi.fn<(page: Electron.MessageBoxOptions) => Promise<number>>(async () => 1);
    return { ctx, ask, disableAutoReply };
}

it('turns the reply off once it is confirmed, naming the mailbox and the text', async () => {
    const f = context();

    await expect(turnOffAutoReply(f.ctx, true, f.ask)).resolves.toBe(true);

    expect(f.ask.mock.calls[0][0].detail).toContain('me@x.com');
    expect(f.ask.mock.calls[0][0].detail).toContain('Отпуск');
    expect(f.disableAutoReply).toHaveBeenCalledOnce();
});

it('leaves the reply on when the person says no', async () => {
    const f = context();
    f.ask.mockResolvedValue(0);

    await expect(turnOffAutoReply(f.ctx, false, f.ask)).resolves.toBe(false);

    expect(f.disableAutoReply).not.toHaveBeenCalled();
});

it('asks nothing about a reply that is already off', async () => {
    const f = context({ ...on, state: 'off' });

    await expect(turnOffAutoReply(f.ctx, true, f.ask)).resolves.toBe(true);

    expect(f.ask).not.toHaveBeenCalled();
    expect(f.disableAutoReply).not.toHaveBeenCalled();
});
