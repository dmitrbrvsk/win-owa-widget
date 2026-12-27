import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MailService } from '../src/main/mail-service';
import { MailWatch, type WatchedAccount } from '../src/main/mail-watch';
import { MAIL_PAGE_SIZE, type MailSummary } from '../src/shared/mail';

import { remote, setup } from './calendarFixture';

vi.mock('../src/main/log', () => ({
    log: { warn: vi.fn(), info: vi.fn() },
    describeError: () => '',
}));

const letter = (id: string, time: string): MailSummary => ({
    id,
    changeKey: '',
    subject: `Subject ${id}`,
    from: { name: id, address: `${id}@example.com` },
    received: `2026-12-27T${time}:00Z`,
    isRead: false,
    hasAttachments: false,
});

let answer: MailSummary[];
let enabled: boolean;
let account: WatchedAccount;
let watch: MailWatch;
const check = vi.fn<WatchedAccount['mail']['check']>();
const arrived = vi.fn();
const changed = vi.fn();

beforeEach(() => {
    answer = [letter('a', '12:00')];
    enabled = true;
    check.mockReset().mockImplementation(async () => ({ unread: answer.length, items: answer }));
    arrived.mockReset();
    changed.mockReset();
    account = { id: 'a', visible: true, mail: { check } };
    watch = new MailWatch({ accounts: () => [account], enabled: () => enabled, arrived, changed });
});

describe('the background mail check', () => {
    it('only remembers the state on the first check', async () => {
        await watch.check('a');
        expect(arrived).not.toHaveBeenCalled();
        expect(changed).toHaveBeenCalledExactlyOnceWith('a');
    });

    it('reports the letters delivered after the previous check, all at once', async () => {
        await watch.check('a');
        answer = [letter('c', '12:02'), letter('b', '12:01'), letter('a', '12:00')];
        await watch.check('a');
        expect(arrived).toHaveBeenCalledExactlyOnceWith(account, [answer[0], answer[1]]);
    });

    it('stays quiet when an older letter turns unread again', async () => {
        await watch.check('a');
        answer = [letter('a', '12:00'), letter('old', '09:00')];
        await watch.check('a');
        expect(arrived).not.toHaveBeenCalled();
    });

    it('announces a change only when there is one', async () => {
        await watch.check('a');
        await watch.check('a');
        expect(changed).toHaveBeenCalledTimes(1);
    });

    it('checks once more when asked while a check is running', async () => {
        const first = watch.check('a');
        answer = [];
        await Promise.all([first, watch.check('a'), watch.check('a')]);
        expect(check).toHaveBeenCalledTimes(2);
        expect(watch.unread()).toBe(0);
    });

    it('drops an answer that arrives after privacy was enabled', async () => {
        check.mockImplementationOnce(async () => {
            enabled = false;
            return { unread: 1, items: [letter('b', '12:01')] };
        });
        await watch.check('a');
        expect(arrived).not.toHaveBeenCalled();
        expect(changed).not.toHaveBeenCalled();
    });

    it('swallows a mail failure and runs one check per account at a time', async () => {
        check.mockRejectedValue(new Error('no mailbox'));
        await Promise.all([watch.check('a'), watch.check('a')]);
        expect(check).toHaveBeenCalledTimes(1);
        await watch.check('a');
        expect(check).toHaveBeenCalledTimes(2);
    });

    it('starts over for a forgotten or cleared account', async () => {
        await watch.check('a');
        watch.forget('a');
        answer = [letter('b', '12:01')];
        await watch.check('a');
        watch.clear();
        answer = [letter('c', '12:02')];
        await watch.check('a');
        expect(arrived).not.toHaveBeenCalled();
    });

    it('counts and lists only the accounts that are shown and still exist', async () => {
        const second: WatchedAccount = { id: 'b', label: 'Second', visible: true, mail: { check } };
        let accounts = [account, second];
        watch = new MailWatch({
            accounts: () => accounts,
            enabled: () => true,
            arrived,
            changed,
        });
        await watch.check('a');
        answer = [letter('n', '13:00'), letter('m', '11:00')];
        await watch.check('b');
        expect(watch.unread()).toBe(3);
        expect(watch.items().map((item) => [item.id, item.accountId])).toEqual([
            ['n', 'b'],
            ['a', 'a'],
            ['m', 'b'],
        ]);
        accounts = [{ ...account, visible: false }];
        expect(watch.unread()).toBe(0);
        expect(watch.items()).toEqual([]);
    });

    it('knows every conversation it found, listed or not', async () => {
        answer = [1, 2, 3, 4, 5, 6, 7].map((n) => letter(String(n), `1${n}:00`));
        await watch.check('a');
        expect(watch.has('a', '1')).toBe(true);
        expect(watch.has('a', 'other')).toBe(false);
        expect(watch.has('b', '1')).toBe(false);
    });

    it('lists the five latest letters', async () => {
        answer = [1, 2, 3, 4, 5, 6, 7].map((n) => letter(String(n), `1${n}:00`));
        await watch.check('a');
        expect(watch.items().map((item) => item.id)).toEqual(['7', '6', '5', '4', '3']);
        expect(watch.unread()).toBe(7);
    });

    it('checks every account', async () => {
        watch.checkAll();
        await vi.waitFor(() => expect(check).toHaveBeenCalledOnce());
    });
});

it('asks for the inbox count and the first unread page', async () => {
    const conversations = vi.fn(async () => ({ conversations: [] }));
    const client = {
        folders: async () => [{ id: 'x', distinguishedId: 'inbox', name: 'Inbox', unreadCount: 3 }],
        conversations,
    };
    const service = new MailService({
        demo: false,
        settings: { mailEnabled: true, privacyMode: false },
        requestMail: async (call: (owa: unknown) => unknown) => call({ mail: () => client }),
    } as unknown as ConstructorParameters<typeof MailService>[0]);
    await expect(service.check()).resolves.toEqual({ unread: 3, items: [] });
    expect(conversations).toHaveBeenCalledWith('inbox', undefined, 'unread', MAIL_PAGE_SIZE);
});

it('announces a successful calendar sync only', async () => {
    const { service } = setup();
    const synced = vi.fn();
    service.on('synced', synced);
    await service.syncNow();
    expect(synced).toHaveBeenCalledOnce();
    remote.fetchCalendarView.mockRejectedValueOnce(new Error('offline'));
    await service.syncNow();
    expect(synced).toHaveBeenCalledOnce();
});
