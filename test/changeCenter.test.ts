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
