import { type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type CalendarService } from '../src/main/calendar-service';
import { registerMail } from '../src/main/mail-ipc';
import { type MailWatch } from '../src/main/mail-watch';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { MAIL_STALE } from '../src/shared/mail';
import { DemoMailbox } from '../src/shared/mail-demo';
import { IPC } from '../src/shared/types';

const ui = vi.hoisted(() => ({
    closed: undefined as (() => void) | undefined,
    contents: {
        isDestroyed: () => false,
    },
    popup: {},
    popupContents: {},
    window: {
        isDestroyed: () => false,
        isMinimized: () => false,
        restore: vi.fn(),
        show: vi.fn(),
        focus: vi.fn(),
        destroy: vi.fn(),
        once: vi.fn(),
        webContents: {},
    },
}));
vi.mock('electron', () => ({
    BrowserWindow: {
        fromWebContents: (sender: unknown) =>
            new Map<unknown, unknown>([
                [ui.contents, ui.window],
                [ui.popupContents, ui.popup],
            ]).get(sender) ?? null,
    },
}));
vi.mock('../src/main/windows', () => ({ createMailWindow: vi.fn(() => ui.window) }));
vi.mock('../src/main/unsaved-input', () => ({ guardUnsavedInput: vi.fn() }));

beforeEach(() => {
    vi.clearAllMocks();
    ui.closed = undefined;
    ui.window.webContents = ui.contents;
    ui.window.once.mockImplementation((name: string, callback: () => void) => {
        if (name === 'closed') ui.closed = callback;
    });
    ui.window.destroy.mockImplementation(() => ui.closed?.());
});

describe('mail IPC is gated independently of calendar access', () => {
    function setup(enabled = false) {
        const settings = { ...DEFAULT_SETTINGS, mailEnabled: enabled };
        const demo = new DemoMailbox();
        const inbox = vi.fn(async () => demo.inbox(0));
        type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
        const sendMail = vi.fn();
        const bind = vi.fn();
        const findTime = vi.fn(async () => {});
        const check = vi.fn(async () => {});
        const thread = vi.fn(async () => ({ messages: [] }));
        const change = vi.fn(async (refs: Array<{ id: string }>) =>
            refs.map(({ id }) => ({ id: `${id}-moved` })),
        );
        const confirm = vi.fn<(page: Electron.MessageBoxOptions) => Promise<number>>(async () => 1);
        const handlers = new Map<string, Handler>();
        const controller = registerMail({
            settings: () => settings,
            context: () => ({
                calendar: {
                    accountRevision: 0,
                    settings,
                    mail: {
                        desktop: {
                            mailInbox: inbox,
                            mailMessage: (id: string) => demo.message(id),
                            folders: () => demo.folders(),
                            change,
                            sendMail,
                            thread,
                        },
                    },
                    participantGroupState: () => ({ account: 'owner' }),
                } as unknown as CalendarService,
                check: () => {},
                id: 'acc',
            }),
            bind,
            findTime,
            openExternal: vi.fn(),
            label: () => 'Work',
            confirm,
            popup: () => ui.popup as unknown as BrowserWindow,
            watch: () =>
                ({
                    check,
                    items: () => [{ id: 'unread' }],
                    has: (_account: string, id: string) => id === 'unread',
                }) as unknown as MailWatch,
            handle: (name, handler) => {
                handlers.set(name, handler as Handler);
            },
        });
        const call = (name: string, sender: unknown = ui.contents, ...args: unknown[]) =>
            handlers.get(name)!({ sender } as IpcMainInvokeEvent, ...args);
        return {
            settings,
            inbox,
            findTime,
            controller,
            call,
            confirm,
            sendMail,
            change,
            bind,
            thread,
            check,
        };
    }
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
});
