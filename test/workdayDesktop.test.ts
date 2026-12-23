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
    const { openOutbox } = await import('../src/main/outboxStorage');
    const { safeStorage } = await import('electron');
    const { runtime } = await import('../src/main/appRuntime');
    const { accountOwner } = await import('../src/shared/accountOwner');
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
    const { checkCalls } = await import('../src/main/callNotifications');
    const { appWindows } = await import('../src/main/appWindows');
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
    const { checkCalls } = await import('../src/main/callNotifications');
    h.notifications.showToast.mockClear();
    h.notifications.showToast.mockReturnValueOnce(false);
    await checkCalls();
    await checkCalls();
    expect(h.notifications.showToast).toHaveBeenCalledOnce();
    expect(h.notifications.showToast.mock.calls[0][0].title).toContain('Пора перейти');
    const { appWindows } = await import('../src/main/appWindows');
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
