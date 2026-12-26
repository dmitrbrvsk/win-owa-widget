import { expect, it, vi } from 'vitest';

import { IPC } from '../src/shared/types';

import { online } from './onlineWidget';

it('keeps new changes across window closes, protects newer updates and clears on privacy', async () => {
    const h = await online();
    await h.save({ changePanel: true });
    const moved = { ...h.events[2], end: h.events[3].end };
    await h.sync([moved]);
    const entry = (await h.snap('changes')).calendarChanges![0];
    expect(entry.kind).toBe('moved');
    expect(entry.before?.end).toBe(h.events[2].end);
    expect(h.notifications.showToast).not.toHaveBeenCalled();
    await h.call('changes', 'closeWindow');
    await h.call('settings', 'openChanges');
    expect((await h.snap('changes')).calendarChanges).toEqual([entry]);
    await h.sync([{ ...moved, isCancelled: true }]);
    await h.call('changes', 'dismissChanges', [entry.token]);
    expect((await h.snap('changes')).calendarChanges).toMatchObject([{ kind: 'cancelled' }]);
    await h.call('settings', 'setPrivacyMode', true);
    expect((await h.snap('settings')).calendarChanges).toEqual([]);
});

it('removes answered invitations, permits only explicit dismissal from the panel', async () => {
    const h = await online();
    const invite = { ...h.events[3], responseType: 'notResponded' as const };
    await h.sync([h.events[2], invite]);
    expect((await h.snap('settings')).calendarChanges).toHaveLength(1);
    await h.sync([h.events[2], { ...invite, responseType: 'accepted' }]);
    expect((await h.snap('settings')).calendarChanges).toEqual([]);
    await h.sync([{ ...h.events[2], isCancelled: true }]);
    await h.call('settings', 'openChanges');
    const tokens = (await h.snap('changes')).calendarChanges!.map((c) => c.token);
    await expect(h.call('settings', 'dismissChanges', tokens)).rejects.toThrow();
    await expect(h.call('changes', 'dismissChanges', ['bad'])).rejects.toThrow();
    await h.call('changes', 'dismissChanges', tokens);
    expect((await h.snap('changes')).calendarChanges).toEqual([]);
});

it.each(['removeAccount', 'clearCache'] as const)(
    'preserves changes from other mailboxes on %s',
    async (action) => {
        const h = await online();
        await h.save({ changePanel: true });
        const moved = { ...h.events[2], end: h.events[3].end };
        await h.sync([moved]);
        const expected = (await h.snap('changes')).calendarChanges;
        const second = await h.call('settings', 'addAccount', {
            serverUrl: 'other.example.org',
            label: 'Home',
            username: '',
        });
        await h.call('settings', 'syncNow');
        await h.sync([{ ...moved, isCancelled: true }]);
        const entries = (await h.snap('changes')).calendarChanges!;
        expect(expected).toHaveLength(1);
        expect(entries).toHaveLength(2);
        if (action === 'removeAccount') await h.call('settings', action, second);
        else await h.call('settings', action);
        expect((await h.snap('changes')).calendarChanges).toEqual(
            entries.filter((entry) => entry.accountId === h.account),
        );
    },
);

it('notifies about new changes when minimized and restores the panel on request', async () => {
    const h = await online();
    await h.save({ changePanel: true });
    const moved = { ...h.events[2], end: h.events[3].end };
    await h.sync([moved]);
    const win = h.win('changes');
    win.emit('ready-to-show');
    win.minimized = true;
    win.hide();
    await h.sync([{ ...moved, isCancelled: true }]);
    expect(h.notifications.showToast).toHaveBeenCalledOnce();
    expect(win.focus).not.toHaveBeenCalled();
    await h.call('settings', 'openChanges');
    expect(win.minimized).toBe(false);
    expect(win.visible).toBe(true);
    win.hide();
    await h.sync([h.events[2]]);
    expect(win.visible).toBe(true);
    expect(h.notifications.showToast).toHaveBeenCalledOnce();
});

it('shows the nearest 200 changes and reveals the rest after dismissal', async () => {
    const h = await online();
    await h.save({ changePanel: true });
    const events = Array.from({ length: 201 }, (_, i) => ({
        ...h.events[2],
        id: String(i),
        title: String(i),
        isOrganizer: false,
        responseType: 'notResponded' as const,
        start: new Date(Date.now() + (i + 1) * 60_000).toISOString(),
        end: new Date(Date.now() + (i + 31) * 60_000).toISOString(),
    }));
    await h.sync(events.toReversed());
    const snap = await h.snap('changes');
    const page = snap.calendarChanges!;
    expect(page).toHaveLength(200);
    expect(snap.hiddenCalendarChanges).toBe(1);
    expect(snap.events.find((e) => e.id === page[0].id)?.title).toBe('0');
    await h.call(
        'changes',
        'dismissChanges',
        page.map((e) => e.token),
    );
    const next = await h.snap('changes');
    expect(next.hiddenCalendarChanges).toBe(0);
    expect(next.calendarChanges).toHaveLength(1);
    expect(next.events.find((e) => e.id === next.calendarChanges![0].id)?.title).toBe('200');
});

const at = (hours: number, day = 11) => new Date(2027, 0, day, hours).toISOString();

it('keeps the original unread reschedule after an independent room change', async () => {
    const h = await online();
    await h.save({ changePanel: true });
    const source = {
        ...h.events[2],
        responseType: 'accepted' as const,
        isOrganizer: false,
        location: 'Room 1',
    };
    await h.sync([source]);
    const pending = (await h.snap('settings')).calendarChanges ?? [];
    if (pending.length)
        await h.call(
            'changes',
            'dismissChanges',
            pending.map((c) => c.token),
        );

    const moved = { ...source, start: at(12), end: at(13) };
    await h.sync([moved]);
    expect((await h.snap('changes')).calendarChanges?.[0].kind).toBe('moved');
    await h.sync([{ ...moved, location: 'Room 2' }]);

    const remaining = (await h.snap('changes')).calendarChanges ?? [];
    const rescheduledEntry = remaining.find((entry) => entry.kind === 'moved');
    expect(rescheduledEntry?.before?.start).toBe(source.start);
    expect(rescheduledEntry?.venue).toBe('room');

    await h.sync([
        { ...moved, location: 'Room 2', joinUrl: 'https://teams.microsoft.com/new', end: at(14) },
    ]);
    await h.call('changes', 'dismissChanges', [rescheduledEntry!.token]);
    const combined = (await h.snap('changes')).calendarChanges!;
    expect(combined).toMatchObject([
        { kind: 'moved', venue: 'both', before: { start: source.start } },
    ]);
    await h.call('changes', 'dismissChanges', [combined[0].token]);
    await h.sync([
        { ...moved, location: 'Room 3', joinUrl: 'https://teams.microsoft.com/new', end: at(14) },
    ]);
    expect((await h.snap('changes')).calendarChanges).toMatchObject([
        { kind: 'venue', venue: 'room' },
    ]);
});

async function rescheduled() {
    const h = await online();
    await h.save({ changePanel: true });
    const moved = { ...h.events[2], end: h.events[3].end };
    await h.sync([moved]);
    const win = h.win('changes');
    win.emit('ready-to-show');
    const cancel = () => h.sync([{ ...moved, isCancelled: true }]);
    return { h, win, cancel };
}

it.each(['refused', 'failed'])('falls back if the minimized panel toast is %s', async (mode) => {
    const { h, win, cancel } = await rescheduled();
    win.minimized = true;
    win.hide();
    if (mode === 'refused') h.notifications.showToast.mockReturnValueOnce(false);

    await cancel();
    expect(h.notifications.showToast).toHaveBeenCalledOnce();
    if (mode === 'failed') h.notifications.showToast.mock.calls[0][1].onFailed?.();
    await vi.advanceTimersByTimeAsync(0);

    expect((await h.snap('changes')).calendarChanges?.[0].kind).toBe('cancelled');
    expect(win.isVisible() && !win.isMinimized()).toBe(true);
});

it.each(['dismiss', 'close', 'privacy'] as const)(
    'ignores a delayed failure after %s',
    async (action) => {
        const { h, win, cancel } = await rescheduled();
        win.minimized = true;
        win.hide();
        await cancel();
        const onFailed = h.notifications.showToast.mock.calls[0][1].onFailed!;
        if (action === 'dismiss') {
            const [entry] = (await h.snap('changes')).calendarChanges!;
            await h.call('changes', 'dismissChanges', [entry.token]);
        } else if (action === 'close') await h.call('changes', 'closeWindow');
        else await h.call('settings', 'setPrivacyMode', true);
        onFailed();
        expect(win.visible).toBe(false);
        expect(win.minimized).toBe(true);
        const { appWindows } = await import('../src/main/app-windows');
        expect(appWindows.changesWin).toBe(action === 'dismiss' ? win : undefined);
    },
);

it('signals new changes if the panel is behind other applications without stealing focus', async () => {
    const { h, win, cancel } = await rescheduled();
    const show = vi.spyOn(win, 'showInactive');
    expect(win.isVisible()).toBe(true);
    expect(win.isFocused()).toBe(false);

    await cancel();

    expect(win.focus).not.toHaveBeenCalled();
    expect(show.mock.calls.length + h.notifications.showToast.mock.calls.length).toBeGreaterThan(0);
    expect(win.moveTop).toHaveBeenCalledOnce();
});

it('does not raise the active panel a second time', async () => {
    const { h, win, cancel } = await rescheduled();
    win.isFocused.mockReturnValue(true);
    await cancel();
    expect(win.moveTop).not.toHaveBeenCalled();
    expect(win.focus).not.toHaveBeenCalled();
    expect(h.notifications.showToast).not.toHaveBeenCalled();
});

it('keeps the changes window minimized when a delayed failure arrives after the entry expires', async () => {
    const h = await online();
    await h.save({ changePanel: true });
    const moved = {
        ...h.events[2],
        start: new Date(Date.now() - 600_000).toISOString(),
        end: new Date(Date.now() + 3000).toISOString(),
    };
    await h.sync([moved]);
    const win = h.win('changes');
    win.emit('ready-to-show');
    win.minimized = true;
    win.hide();
    await h.sync([{ ...moved, isCancelled: true }]);
    const onFailed = h.notifications.showToast.mock.calls[0][1].onFailed!;
    vi.setSystemTime(new Date(Date.now() + 5000));
    onFailed();
    expect((await h.snap('changes')).calendarChanges).toEqual([]);
    expect(win.isMinimized()).toBe(true);
});

it('pushes the next live changes when a full page expires without a sync', async () => {
    const h = await online();
    await h.save({ changePanel: true });
    const rows = Array.from({ length: 201 }, (_, i) => ({
        ...h.events[2],
        id: String(i),
        title: String(i),
        isOrganizer: false,
        responseType: 'notResponded' as const,
        start: new Date(Date.now() - 60_000 + i).toISOString(),
        end: new Date(Date.now() + (i === 200 ? 3_600_000 : 5000)).toISOString(),
    }));
    await h.sync(rows);
    const page = await h.snap('changes');
    expect(page.calendarChanges).toHaveLength(200);
    expect(page.hiddenCalendarChanges).toBe(1);
    const pending = page.events.find((e) => e.title === '200')!;
    const { send } = h.win('changes').webContents;
    send.mockClear();
    h.client.fetchCalendarView.mockClear();

    await vi.advanceTimersByTimeAsync(5001);

    expect(h.client.fetchCalendarView).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
        IPC.snapshot,
        expect.objectContaining({
            calendarChanges: [expect.objectContaining({ id: pending.id })],
            hiddenCalendarChanges: 0,
        }),
    );
});
