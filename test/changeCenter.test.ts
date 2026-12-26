import { expect, it } from 'vitest';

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
