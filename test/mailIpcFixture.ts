// The mail IPC handlers over a fake window: what the main process is given is all made up.
import { type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { beforeEach, vi } from 'vitest';

import { type CalendarService } from '../src/main/calendar-service';
import { registerMail } from '../src/main/mail-ipc';
import { type MailWatch } from '../src/main/mail-watch';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { DemoMailbox } from '../src/shared/mail-demo';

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

export function setup(enabled = false) {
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
    const autoReply = vi.fn(async () => ({ state: 'on', message: 'Away', external: false }));
    const disableAutoReply = vi.fn(async () => {});
    const openExternal = vi.fn(async () => {});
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
                        autoReply,
                        disableAutoReply,
                    },
                },
                participantGroupState: () => ({ account: 'owner' }),
            } as unknown as CalendarService,
            check: () => {},
            id: 'acc',
        }),
        bind,
        findTime,
        openExternal,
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
        disableAutoReply,
        openExternal,
    };
}

export { ui };
