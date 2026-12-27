import { EventEmitter } from 'node:events';
import { beforeEach, expect, it, vi } from 'vitest';

import { runtime } from '../src/main/app-runtime';
import { appWindows } from '../src/main/app-windows';
import { broadcast } from '../src/main/broadcast';
import { type CalendarService } from '../src/main/calendar-service';
import { connectMail } from '../src/main/mail-background';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { dismissToastGroup, showToast } from '../src/main/toasts';
import { type MailSummary } from '../src/shared/mail';
import { type AppSettings, IPC } from '../src/shared/types';

vi.mock('../src/main/app-actions', () => ({ uiLang: () => 'ru' }));
vi.mock('../src/main/broadcast', () => ({ broadcast: vi.fn() }));
vi.mock('../src/main/toasts', () => ({ showToast: vi.fn(), dismissToastGroup: vi.fn() }));
vi.mock('../src/main/log', () => ({
    log: { warn: vi.fn(), info: vi.fn() },
    describeError: () => '',
}));

const letter = (id: string, minute: number): MailSummary => ({
    id,
    changeKey: '',
    subject: id,
    from: { name: 'Анна', address: 'anna@example.com' },
    received: `2026-12-27T12:0${minute}:00Z`,
    isRead: false,
    hasAttachments: false,
});

const on: AppSettings = { ...DEFAULT_SETTINGS, mailEnabled: true };
const check = vi.fn();
let lifecycle: EventEmitter;
let items: MailSummary[];

const synced = async () => {
    lifecycle.emit('synced');
    await new Promise<void>((resolve) => {
        setImmediate(resolve);
    });
};

beforeEach(() => {
    vi.clearAllMocks();
    items = [letter('first', 0)];
    check.mockImplementation(async () => ({ unread: items.length, items }));
    // eslint-disable-next-line unicorn/prefer-event-target -- Stands in for the calendar's EventEmitter.
    lifecycle = new EventEmitter();
    runtime.service = { settings: on, mail: { check } } as unknown as CalendarService;
    connectMail(lifecycle as unknown as CalendarService);
});

it('notifies about the letters that arrived after the first check', async () => {
    await synced();
    expect(showToast).not.toHaveBeenCalled();
    items = [letter('second', 1), ...items];
    await synced();
    expect(showToast).toHaveBeenCalledExactlyOnceWith(
        { title: 'Анна', body: 'second', buttons: [] },
        { onClick: expect.any(Function) as () => void },
        { group: 'mail:', accountId: undefined },
    );
});

it('tells the windows when the unread mail changes', async () => {
    const send = vi.fn();
    appWindows.popup = { isDestroyed: () => false, webContents: { send } } as never;
    await synced();
    expect(broadcast).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledExactlyOnceWith(IPC.mailChanged, undefined);
    expect(runtime.mailWatch?.unread()).toBe(1);
    appWindows.popup = undefined;
});

it('opens the letter of a clicked notification, or the inbox for several', async () => {
    const open = vi.fn();
    appWindows.mail = { open, window: undefined } as never;
    const click = () => vi.mocked(showToast).mock.lastCall![1].onClick!();
    await synced();
    items = [letter('second', 1), ...items];
    await synced();
    click();
    expect(open).toHaveBeenLastCalledWith({ accountId: undefined, conversation: 'second' });
    items = [letter('fourth', 3), letter('third', 2), ...items];
    await synced();
    click();
    expect(open).toHaveBeenLastCalledWith({ accountId: undefined, conversation: undefined });
    appWindows.mail = undefined;
});

it('stays silent when notifications are off', async () => {
    runtime.service.settings = { ...on, mailNotify: false };
    await synced();
    items = [letter('second', 1), ...items];
    await synced();
    expect(showToast).not.toHaveBeenCalled();
    expect(check).toHaveBeenCalledTimes(2);
});

it('does not ask the server when nothing would show the answer', async () => {
    runtime.service.settings = { ...on, mailNotify: false, mailTray: false };
    await synced();
    expect(check).not.toHaveBeenCalled();
});

it('checks as soon as mail is enabled and takes notifications back when it is not', async () => {
    lifecycle.emit('settings', { ...on, mailEnabled: false }, on);
    await vi.waitFor(() => expect(check).toHaveBeenCalledOnce());
    runtime.service.settings = { ...on, mailEnabled: false };
    lifecycle.emit('settings', on, runtime.service.settings);
    expect(dismissToastGroup).toHaveBeenCalledWith('mail:');
});
