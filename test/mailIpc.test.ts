import { type IpcMainInvokeEvent } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type CalendarService } from '../src/main/calendar-service';
import { registerMail } from '../src/main/mail-ipc';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { DemoMailbox } from '../src/shared/mail-demo';
import { IPC } from '../src/shared/types';

const ui = vi.hoisted(() => ({
    closed: undefined as (() => void) | undefined,
    contents: {
        isDestroyed: () => false,
        on: vi.fn<(event: string, listener: (event: object) => void) => void>(),
    },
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
        fromWebContents: (sender: unknown) => (sender === ui.contents ? ui.window : undefined),
    },
}));
vi.mock('../src/main/windows', () => ({ createMailWindow: vi.fn(() => ui.window) }));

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
        const resume = vi.fn();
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
                        },
                    },
                    participantGroupState: () => ({ account: 'owner' }),
                } as unknown as CalendarService,
                check: () => {},
            }),
            bind: () => {},
            label: () => 'Work',
            confirm,
            holdClosing: () => resume,
            handle: (name, handler) => {
                handlers.set(name, handler as Handler);
            },
        });
        const call = (name: string, sender: unknown = ui.contents, ...args: unknown[]) =>
            handlers.get(name)!({ sender } as IpcMainInvokeEvent, ...args);
        return { settings, inbox, controller, call, confirm, sendMail, change, resume };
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
    it('lets the window leave an unsent draft only after consent, without blocking', async () => {
        const f = setup(true);
        f.call(IPC.openMail);
        const [, unload] = ui.contents.on.mock.calls.find(
            ([name]) => name === 'will-prevent-unload',
        )!;
        const preventDefault = vi.fn();
        const ask = async (response: number) => {
            f.confirm.mockResolvedValueOnce(response);
            unload({ preventDefault });
            await vi.waitFor(() => expect(f.confirm).toHaveBeenCalled());
        };
        await ask(0);
        expect(ui.window.destroy).not.toHaveBeenCalled();
        expect(f.resume).not.toHaveBeenCalled();
        await ask(1);
        await vi.waitFor(() => expect(f.resume).toHaveBeenCalledOnce());
        expect(ui.window.destroy).toHaveBeenCalledOnce();
        expect(preventDefault).not.toHaveBeenCalled();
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
        await expect(move()).rejects.toThrow('Refresh mail');
    });
    it('blocks mail during privacy mode even if it is enabled', () => {
        const f = setup(true);
        f.settings.privacyMode = true;
        expect(() => f.call(IPC.openMail)).toThrow();
        expect(() => f.call(IPC.mailInbox, ui.contents, 'owner', 0)).toThrow();
        expect(f.inbox).not.toHaveBeenCalled();
    });
});
