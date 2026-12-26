import { expect, it, vi } from 'vitest';

import { type Delivery, type OutboxItem } from '../src/shared/outbox';

import { online } from './onlineWidget';

const draft: Delivery = {
    to: ['dev@example.com'],
    cc: [],
    subject: 'Weekly review',
    body: 'Agenda',
    undo: 20,
};

it('persists only confirmed mail in its mailbox and refuses cross-account access and unencrypted writes', async () => {
    const h = await online();
    const { openOutbox } = await import('../src/main/outbox-storage');
    const { safeStorage } = await import('electron');
    const { runtime } = await import('../src/main/app-runtime');
    const { accountOwner } = await import('../src/shared/account-owner');
    const owner = accountOwner(runtime.accounts!.calendar(h.account).settings.account);
    await h.call('settings', 'openCalendar');
    const queue = () => h.call('calendar', 'queueLetter', h.account, draft);
    h.prompt.mockResolvedValueOnce({ response: 0 });
    expect(await queue()).toBeNull();
    const item = (await queue()) as OutboxItem;
    expect(item.due).toBe(Date.now() + 20_000);
    const restored = openOutbox(h.account, owner, vi.fn());
    expect(restored.list()).toEqual([item]);
    expect(() => openOutbox(h.account, 'unrelated', vi.fn())).toThrow();
    expect(await h.call('calendar', 'cancelLetter', h.account, item.id)).toMatchObject({
        body: 'Agenda',
    });
    expect(openOutbox(h.account, owner, vi.fn()).list()).toEqual([]);
    vi.spyOn(safeStorage, 'isEncryptionAvailable').mockReturnValue(false);
    await expect(queue()).rejects.toThrow('encrypted');
    expect(await h.call('calendar', 'listLetters', h.account)).toEqual([]);
});

it('checks the full description once and shows missing links in an app window, respecting privacy', async () => {
    const h = await online();
    await h.save({ reminderStyle: 'window', reminderMinutes: 1 });
    const event = {
        ...h.events[2],
        id: 'no-link',
        isOrganizer: false,
        responseType: 'accepted' as const,
        start: new Date(Date.now() + 600_000).toISOString(),
        end: new Date(Date.now() + 3_600_000).toISOString(),
        joinUrl: undefined,
        location: undefined,
        bodyPreview: undefined,
    };
    await h.sync([event]);
    h.client.fetchDetails.mockResolvedValue({ attendees: [] });
    const { checkCalls } = await import('../src/main/call-notifications');
    const { appWindows } = await import('../src/main/app-windows');
    await checkCalls();
    await checkCalls();
    expect(h.client.fetchDetails).toHaveBeenCalledOnce();
    expect(appWindows.reminderWindow.payload()?.callAlerts?.[0].kind).toBe('missing');
    await h.call('settings', 'setPrivacyMode', true);
    await checkCalls();
    expect(h.client.fetchDetails).toHaveBeenCalledOnce();
});

it('gives a separate transition alert, falls back from native notifications and ignores private data', async () => {
    const h = await online('ru');
    await h.save({ reminderStyle: 'system', reminderMinutes: 5 });
    const time = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
    const current = {
        ...h.events[2],
        id: 'current',
        start: time(-8),
        end: time(2),
        responseType: 'accepted' as const,
    };
    const next = {
        ...current,
        id: 'second',
        start: time(2),
        end: time(32),
        joinUrl: 'https://example.com/room',
    };
    await h.sync([current, next]);
    const { checkCalls } = await import('../src/main/call-notifications');
    h.notifications.showToast.mockClear();
    h.notifications.showToast.mockReturnValueOnce(false);
    await checkCalls();
    await checkCalls();
    expect(h.notifications.showToast).toHaveBeenCalledOnce();
    expect(h.notifications.showToast.mock.calls[0][0].title).toContain('Пора перейти');
    const { appWindows } = await import('../src/main/app-windows');
    expect(appWindows.reminderWindow.payload()?.callAlerts?.[0].kind).toBe('switch');
});

it('returns only person-hours for the selected period, including an event outside the synced range', async () => {
    const h = await online();
    await h.call('settings', 'openStats');
    const start = '2026-11-02T10:00:00Z';
    const end = '2026-11-02T11:00:00Z';
    h.client.fetchCalendarView.mockResolvedValue([
        { ...h.events[2], id: 'historic', isOrganizer: true, start, end },
    ]);
    h.client.fetchDetails.mockResolvedValue({
        attendees: [{ name: 'Guest', kind: 'required', response: 'accepted' }],
    });
    const request = () => h.call('stats', 'getTeamStats', { start, end }, h.account);
    expect(await request()).toEqual({ hours: 2, meetings: 1, checked: 1, total: 1 });
    await h.call('settings', 'setPrivacyMode', true);
    await expect(request()).rejects.toThrow();
});

it.each(['rescheduled', 'deleted', 'cancelled'])(
    'retires a stale call reminder when the meeting is %s',
    async (change) => {
        const h = await online();
        await h.save({ reminderStyle: 'window', reminderMinutes: 1 });
        const time = (m: number) => new Date(Date.now() + 60_000 * m).toISOString();
        const active = {
            ...h.events[2],
            id: 'now',
            responseType: 'accepted' as const,
            start: time(-10),
            end: time(3),
        };
        const next = {
            ...active,
            id: 'next',
            start: time(2),
            end: time(30),
            joinUrl: 'https://example.org/old',
        };
        await h.sync([active, next]);
        const { checkCalls } = await import('../src/main/call-notifications');
        await checkCalls();
        expect(await h.call('settings', 'getReminder')).toMatchObject({
            events: [{ joinUrl: next.joinUrl }],
        });
        const updated =
            change === 'cancelled'
                ? { ...next, isCancelled: true }
                : { ...next, start: time(60), end: time(90), joinUrl: 'https://example.org/new' };
        await h.sync(change === 'deleted' ? [active] : [active, updated]);
        expect(await h.call('settings', 'getReminder')).toBeNull();
    },
);

it('invalidates an open outbox and its stored mail on owner change with the same account id', async () => {
    const h = await online();
    await h.call('settings', 'openCalendar');
    await h.call('calendar', 'queueLetter', h.account, draft);
    const before = await h.snap('calendar');
    const original = before.accounts!.find((a) => a.id === h.account)!;
    const { settings } = await h.snap('settings');
    await h.save({ account: { ...settings.account, serverUrl: 'new.example.org' } });
    const after = await h.snap('calendar');
    const current = after.accounts!.find((a) => a.id === h.account)!;
    expect(current.ownerRevision).not.toEqual(original.ownerRevision);
    expect(await h.call('calendar', 'listLetters', h.account)).toEqual([]);
});

it('does not repeat a missing-link toast on an unrelated invitation update', async () => {
    const h = await online();
    await h.save({ reminderStyle: 'system', reminderMinutes: 1 });
    const event = {
        ...h.events[2],
        id: 'no-link',
        changeKey: 'a',
        isOrganizer: false,
        responseType: 'accepted' as const,
        start: new Date(Date.now() + 540_000).toISOString(),
        end: new Date(Date.now() + 3_600_000).toISOString(),
        joinUrl: undefined,
        location: undefined,
        bodyPreview: undefined,
    };
    await h.sync([event]);
    h.client.fetchDetails.mockResolvedValue({ attendees: [] });
    const { checkCalls } = await import('../src/main/call-notifications');
    h.notifications.showToast.mockClear();
    await checkCalls();
    await h.sync([{ ...event, changeKey: 'b', title: 'Corrected title' }]);
    await checkCalls();
    expect(
        h.notifications.showToast.mock.calls.filter(
            ([note]) => note.title === 'No call link found',
        ),
    ).toHaveLength(1);
});

it('still warns of a call transition when another link lookup is taking a long time', async () => {
    const h = await online();
    await h.save({ reminderStyle: 'system', reminderMinutes: 1 });
    const time = (m: number) => new Date(Date.now() + 60_000 * m).toISOString();
    const active = {
        ...h.events[2],
        id: 'now',
        responseType: 'accepted' as const,
        start: time(-10),
        end: time(3),
    };
    const unlinked = {
        ...active,
        id: 'other',
        isOrganizer: false,
        start: time(9),
        end: time(40),
        joinUrl: undefined,
    };
    await h.sync([active, unlinked]);
    const { checkCalls } = await import('../src/main/call-notifications');
    const pending = Promise.withResolvers<{ attendees: [] }>();
    h.client.fetchDetails.mockReturnValueOnce(pending.promise);
    const lookup = checkCalls();
    await h.sync([
        active,
        unlinked,
        {
            ...active,
            id: 'next',
            start: time(2),
            end: time(30),
            joinUrl: 'https://example.org/call',
        },
    ]);
    await checkCalls();
    pending.resolve({ attendees: [] });
    await lookup;
    expect(h.notifications.showToast.mock.calls.map(([note]) => note.title)).toContain(
        'Your next meeting is starting',
    );
});

it('drops an obsolete link check when the invitation was declined during the lookup', async () => {
    const h = await online();
    await h.save({ reminderStyle: 'window', reminderMinutes: 1 });
    const event = {
        ...h.events[2],
        id: 'no-link',
        isOrganizer: false,
        responseType: 'accepted' as const,
        start: new Date(Date.now() + 540_000).toISOString(),
        end: new Date(Date.now() + 3_600_000).toISOString(),
        joinUrl: undefined,
        changeKey: undefined,
    };
    await h.sync([event]);
    const { checkCalls } = await import('../src/main/call-notifications');
    const pending = Promise.withResolvers<{ attendees: [] }>();
    h.client.fetchDetails.mockReturnValueOnce(pending.promise);
    const lookup = checkCalls();
    await h.sync([{ ...event, responseType: 'declined' }]);
    pending.resolve({ attendees: [] });
    await lookup;
    expect(await h.call('settings', 'getReminder')).toBeNull();
});

it.each([
    ['net::ERR_NAME_NOT_RESOLVED', 'Организатор не предупрежден'],
    ['net::ERR_CONNECTION_RESET', 'Проверьте отправленные письма'],
])('tells a late notice that certainly failed from an unclear one (%s)', async (detail, title) => {
    const h = await online('ru');
    await h.save({ reminderStyle: 'system', reminderMinutes: 5 });
    const { OwaError } = await import('../src/main/owa/errors');
    h.sendMail.mockRejectedValue(new OwaError('network', 'Offline', undefined, detail));
    await h.sync([
        {
            ...h.events[2],
            id: 'soon',
            isOrganizer: false,
            responseType: 'accepted',
            organizerEmail: 'person@example.com',
            start: new Date(Date.now() + 240_000).toISOString(),
            end: new Date(Date.now() + 3_600_000).toISOString(),
        },
    ]);
    await vi.advanceTimersByTimeAsync(30_000);
    const reminder = h.notifications.showToast.mock.calls.find(
        (call) => (call[2] as { group?: string } | undefined)?.group === 'reminder',
    )!;
    h.notifications.showToast.mockClear();
    reminder[1].onAction!('late', 5);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.sendMail).toHaveBeenCalledOnce();
    expect(h.notifications.showToast.mock.calls.map(([note]) => note.title)).toEqual([title]);
});
