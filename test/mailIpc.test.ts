import { type IpcMainInvokeEvent } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type CalendarService } from '../src/main/calendarService';
import { registerMail } from '../src/main/mailIpc';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { DemoMailbox } from '../src/shared/mailDemo';
import { IPC } from '../src/shared/types';

const ui = vi.hoisted(() => ({
    closed: undefined as (() => void) | undefined,
    contents: { isDestroyed: () => false },
    window: {
        isDestroyed: () => false,
        isMinimized: () => false,
        restore: vi.fn(),
        show: vi.fn(),
        focus: vi.fn(),
        close: vi.fn(),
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
    ui.window.close.mockImplementation(() => ui.closed?.());
});

describe('mail IPC is gated independently of calendar access', () => {
    function setup(enabled = false) {
        const settings = { ...DEFAULT_SETTINGS, mailEnabled: enabled };
        const demo = new DemoMailbox();
        const inbox = vi.fn(async () => demo.inbox(0));
        type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
        const handlers = new Map<string, Handler>();
        const controller = registerMail({
            settings: () => settings,
            context: () => ({
                calendar: {
                    accountRevision: 0,
                    mail: { mailInbox: inbox },
                    participantGroupState: () => ({ account: 'owner' }),
                } as unknown as CalendarService,
                check: () => {},
            }),
            bind: () => {},
            label: () => 'Work',
            confirm: async () => 0,
            handle: (name, handler) => {
                handlers.set(name, handler as Handler);
            },
        });
        const call = (name: string, sender: unknown = ui.contents, ...args: unknown[]) =>
            handlers.get(name)!({ sender } as IpcMainInvokeEvent, ...args);
        return { settings, inbox, controller, call };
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
        expect(ui.window.close).toHaveBeenCalledOnce();
        expect(() => f.call(IPC.mailInbox, ui.contents, 'owner', 0)).toThrow();
    });
    it('blocks mail during privacy mode even if it is enabled', () => {
        const f = setup(true);
        f.settings.privacyMode = true;
        expect(() => f.call(IPC.openMail)).toThrow();
        expect(() => f.call(IPC.mailInbox, ui.contents, 'owner', 0)).toThrow();
        expect(f.inbox).not.toHaveBeenCalled();
    });
});
