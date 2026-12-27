import { describe, expect, it, vi } from 'vitest';

import { MAIL_STALE } from '../src/shared/mail';
import { DemoMailbox } from '../src/shared/mail-demo';
import { IPC } from '../src/shared/types';

import { setup, ui } from './mailIpcFixture';

describe('mail IPC is gated independently of calendar access', () => {
    it('does not open a window or query any email while off', () => {
        const f = setup();
        expect(() => f.call(IPC.openMail)).toThrow();
        expect(() => f.call(IPC.mailInbox, ui.contents, 'owner', 0)).toThrow();
        expect(() => f.call(IPC.mailMessage, ui.contents, 'owner', 'arbitrary')).toThrow();
        expect(() => f.call(IPC.mailSend, ui.contents, 'owner', {})).toThrow();
        expect(f.inbox).not.toHaveBeenCalled();
    });
    it('allows the mail window only and closes it when disabled', async () => {
        const f = setup(true);
        f.call(IPC.openMail);
        expect(() => f.call(IPC.mailInbox, { isDestroyed: () => false }, 'owner', 0)).toThrow(
            'Open the mail window',
        );
        await f.call(IPC.mailInbox, ui.contents, 'owner', 0);
        expect(f.inbox).toHaveBeenCalledOnce();
        f.settings.mailEnabled = false;
        f.controller.invalidate();
        // close() would let an unsent draft hold the window open in privacy mode.
        expect(ui.window.destroy).toHaveBeenCalledOnce();
        expect(() => f.call(IPC.mailInbox, ui.contents, 'owner', 0)).toThrow();
    });
    it('gives the unread list only to the tray popup', () => {
        const f = setup(true);
        expect(f.call(IPC.mailUnread, ui.popupContents)).toEqual([{ id: 'unread' }]);
        expect(() => f.call(IPC.mailUnread, ui.contents)).toThrow();
        expect(() => f.call(IPC.mailUnread, {})).toThrow();
        f.settings.privacyMode = true;
        expect(() => f.call(IPC.mailUnread, ui.popupContents)).toThrow();
    });
    it('refuses to open a conversation the check never saw', () => {
        const f = setup(true);
        expect(() => f.call(IPC.openMail, ui.popupContents, { conversation: 'guessed' })).toThrow();
        expect(() => f.call(IPC.openMail, ui.popupContents, { conversation: 5 })).toThrow();
        expect(f.bind).not.toHaveBeenCalled();
    });
    it('hands a letter to the mail window once, on its account', async () => {
        const f = setup(true);
        const target = { accountId: 'acc', conversation: 'unread' };
        f.call(IPC.openMail, ui.popupContents, target);
        expect(f.bind).toHaveBeenCalledWith(ui.contents, 'acc');
        expect(f.call(IPC.mailTarget, ui.contents, 'owner')).toEqual({ conversation: 'unread' });
        expect(f.call(IPC.mailTarget, ui.contents, 'owner')).toBeNull();
        await f.call(IPC.mailThread, ui.contents, 'owner', 'unread');
        expect(f.thread).toHaveBeenCalledWith('unread', false);
    });
    it('keeps the letter until the window is on its account', () => {
        const f = setup(true);
        const send = vi.fn();
        ui.window.webContents = Object.assign(ui.contents, { send });
        f.call(IPC.openMail);
        f.call(IPC.openMail, ui.popupContents, { accountId: 'other', conversation: 'unread' });
        expect(send).toHaveBeenCalledExactlyOnceWith(IPC.mailTargeted);
        expect(f.call(IPC.mailTarget, ui.contents, 'owner')).toEqual({ accountId: 'other' });
        expect(f.call(IPC.mailTarget, ui.contents, 'owner')).toEqual({ accountId: 'other' });
    });
    it('reviews the entire desktop draft and cancels before the final send', async () => {
        const f = setup(true);
        f.settings.language = 'en';
        f.call(IPC.openMail);
        const draft = {
            kind: 'new',
            to: ['user@example.com'],
            subject: 'Test',
            body: `${'a'.repeat(2100)}THE END`,
        };
        f.confirm.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
        await expect(f.call(IPC.mailSend, ui.contents, 'owner', draft)).resolves.toEqual({
            status: 'cancelled',
        });
        expect(f.confirm.mock.calls[0][0].buttons).toEqual(['Cancel', 'Next']);
        expect(f.confirm.mock.calls[1][0].detail).toContain('THE END');
        expect(f.sendMail).not.toHaveBeenCalled();
    });
    it('changes only the opened message, to a known folder, without asking', async () => {
        const f = setup(true);
        f.settings.language = 'en';
        f.call(IPC.openMail);
        const args = ['owner', ['demo-mail-1'], 'move', 'archive'];
        const move = () => f.call(IPC.mailChange, ui.contents, ...args);
        expect(() => f.call(IPC.mailChange, {}, ...args)).toThrow('Open the mail window');
        await f.call(IPC.mailFolders, ui.contents, 'owner');
        await f.call(IPC.mailInbox, ui.contents, 'owner', 0);
        await expect(move()).rejects.toThrow('Open the message');
        await f.call(IPC.mailMessage, ui.contents, 'owner', 'demo-mail-1');
        const moved = await move();
        expect(moved).toEqual({ status: 'changed', undo: expect.any(String) as string });
        expect(f.confirm).not.toHaveBeenCalled();
        expect(f.change).toHaveBeenCalledOnce();
        const { undo } = moved as { undo: string };
        expect(() => f.call(IPC.mailUndo, {}, 'owner', undo)).toThrow('Open the mail window');
        await expect(f.call(IPC.mailUndo, ui.contents, 'owner', undo)).resolves.toEqual({
            status: 'changed',
        });
        expect(f.change).toHaveBeenCalledTimes(2);
        // The unread number and the tray list follow what was done in the window.
        expect(f.check.mock.calls).toEqual([['acc'], ['acc']]);
        await expect(move()).rejects.toThrow('Refresh mail');
    });
    it('blocks mail during privacy mode even if it is enabled', () => {
        const f = setup(true);
        f.settings.privacyMode = true;
        expect(() => f.call(IPC.openMail)).toThrow();
        expect(() => f.call(IPC.mailInbox, ui.contents, 'owner', 0)).toThrow();
        expect(f.inbox).not.toHaveBeenCalled();
    });

    it('builds a meeting from the letter the main process loaded', async () => {
        const { call, findTime } = setup(true);
        call(IPC.openMail);
        await call(IPC.mailInbox, ui.contents, 'owner', 0);
        await call(IPC.mailMessage, ui.contents, 'owner', 'demo-mail-1');

        await call(IPC.mailFindTime, ui.contents, 'owner', 'demo-mail-1');

        const { subject, from, to, cc } = new DemoMailbox().message('demo-mail-1');
        expect(findTime).toHaveBeenCalledExactlyOnceWith(
            ui.contents,
            expect.objectContaining({ subject, from, to, cc }),
        );
    });

    it('builds no meeting from a letter that was not opened, or for another window', async () => {
        const { call, findTime } = setup(true);
        call(IPC.openMail);
        await call(IPC.mailInbox, ui.contents, 'owner', 0);

        expect(() => call(IPC.mailFindTime, ui.contents, 'owner', 'demo-mail-1')).toThrow(
            MAIL_STALE,
        );
        expect(() => call(IPC.mailFindTime, ui.popupContents, 'owner', 'demo-mail-1')).toThrow(
            'Open the mail window',
        );
        expect(findTime).not.toHaveBeenCalled();
    });

    it('gives the window a letter to write once', () => {
        const f = setup(true);
        const compose = { to: ['a@x.com'], cc: [], subject: 'Review' };

        f.call(IPC.openMail, ui.popupContents, { compose });

        expect(f.call(IPC.mailTarget, ui.contents, 'owner')).toEqual({ compose });
        expect(f.call(IPC.mailTarget, ui.contents, 'owner')).toBeNull();
    });

    it('reads the automatic reply for the window and turns it off only after a yes', async () => {
        const f = setup(true);
        f.call(IPC.openMail);
        const read = () => f.call(IPC.mailAutoReply, ui.contents, 'owner');
        const off = () => f.call(IPC.mailAutoReplyOff, ui.contents, 'owner');

        await expect(read()).resolves.toMatchObject({ state: 'on', message: 'Away' });
        f.confirm.mockResolvedValueOnce(0);
        await expect(off()).resolves.toBe(false);
        expect(f.disableAutoReply).not.toHaveBeenCalled();

        await expect(off()).resolves.toBe(true);
        expect(f.disableAutoReply).toHaveBeenCalledOnce();
    });
    it('opens a link of a letter for the mail window only, after a yes', async () => {
        const f = setup(true);
        f.call(IPC.openMail);
        const url = 'https://example.org/report';

        expect(() => f.call(IPC.mailOpenLink, { isDestroyed: () => false }, url)).toThrow(
            'Open the mail window',
        );
        await f.call(IPC.mailOpenLink, ui.contents, url);

        expect(f.confirm).toHaveBeenCalledOnce();
        expect(f.openExternal).toHaveBeenCalledExactlyOnceWith(url);
    });
});
