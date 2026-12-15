import { expect, it, vi } from 'vitest';

import { updateMeetingSoap } from '../src/main/owa/ewsMeeting';
import { mapCalendarItem, parseEventDetails } from '../src/main/owa/parse';
import { windowsTimezoneFromIana } from '../src/main/owa/timezone';
import { weeklyFocusSlots } from '../src/shared/calendarPlanning';
import { longStretch } from '../src/shared/freeTime';
import { type Snapshot } from '../src/shared/types';

import { ipcHarness } from './ipcSecurityHarness';

// Use the next full workweek so the same test works after the review date.
const now = new Date();
const monday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 7 - ((now.getDay() + 6) % 7),
);
const at = (dayOffset: number, minute: number) =>
    new Date(
        monday.getFullYear(),
        monday.getMonth(),
        monday.getDate() + dayOffset,
        9,
        minute,
    ).toISOString();
const event = mapCalendarItem({
    IsOrganizer: true,
    Subject: 'Team  sync',
    Start: at(1, 0),
    End: at(1, 15),
    ItemId: { Id: 'one', ChangeKey: 'key' },
    LegacyFreeBusyStatus: 'Busy',
})!;

for (const body of ['First line\r\nSecond line', 'a'.repeat(20_001)]) {
    it(`reschedules without rewriting content (body length ${body.length})`, async () => {
        const h = ipcHarness(false);
        h.service.events = [event];
        h.confirm.mockResolvedValue({ response: 1 });
        let xml = '';
        Object.assign(h.service, {
            client: {
                fetchDetails: async () => parseEventDetails({ TextBody: { Value: body } }),
                fetchCalendarView: async () => [],
                verifyCalendarItem: async () => ({ changeKey: 'key', occurrence: false }),
                updateMeeting: async (...args: Parameters<typeof updateMeetingSoap>) => {
                    xml = updateMeetingSoap(...args);
                },
            },
        });
        const result = await h.call('rescheduleMeeting', {
            id: 'one',
            expectedChangeKey: 'key',
            start: at(1, 60),
            end: at(1, 75),
        });
        expect(result).toMatchObject({ status: 'updated' });
        expect(xml).toContain('calendar:Start');
        expect(xml).toContain('calendar:End');
        expect(xml).not.toMatch(/item:Subject|item:Body/);
    });
}

it('accepts both suggested slots when the second touches an earlier meeting', async () => {
    const h = ipcHarness(false);
    const snap = await h.call<Snapshot>('getSnapshot');
    const slots = weeklyFocusSlots(
        {
            ...snap,
            demo: false,
            accounts: [],
            sync: { phase: 'ok', lastSuccess: now.toISOString() },
            settings: { ...snap.settings, workdayStartHour: 9, workdayEndHour: 18 },
            events: [event],
        },
        monday,
        now,
        30,
        2,
    ).map((s) => ({ start: new Date(s.start).toISOString(), end: new Date(s.end).toISOString() }));
    expect(slots).toEqual([
        { start: at(0, 0), end: at(0, 30) },
        { start: event.end, end: at(1, 45) },
    ]);
    Object.assign(h.service, {
        client: { fetchCalendarView: async () => [event] },
        createMeeting: vi.fn(),
    });
    h.confirm.mockResolvedValue({ response: 1 });
    expect(await h.call('reserveFocusPlan', { slots })).toMatchObject({
        status: 'created',
        created: 2,
    });
});

it('does not silently replace Perth with Moscow', () => {
    expect(windowsTimezoneFromIana('Australia/Perth')).toBe('W. Australia Standard Time');
    expect(windowsTimezoneFromIana('Unknown/Zone')).toBeUndefined();
});

it('does not treat a day off as a marathon of meetings', () => {
    const leave = {
        ...event,
        title: 'Vacation',
        start: at(0, -540),
        end: at(3, -540),
        isAllDay: true,
        showAs: 'oof' as const,
    };
    expect(longStretch([leave], monday, now)).toBeUndefined();
});

it('refuses even a one-minute overlap that appears during confirmation', async () => {
    const h = ipcHarness(false);
    const createMeeting = vi.fn();
    const fetchCalendarView = vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ ...event, end: at(1, 16) }]);
    Object.assign(h.service, { client: { fetchCalendarView }, createMeeting });
    h.confirm.mockResolvedValue({ response: 1 });
    await expect(
        h.call('reserveFocusPlan', { slots: [{ start: at(1, 15), end: at(1, 45) }] }),
    ).rejects.toThrow(/Время занято/);
    expect(h.confirm).toHaveBeenCalledOnce();
    expect(createMeeting).not.toHaveBeenCalled();
});
it('uses the displayed demo calendar for focus checks, including newly created blocks', async () => {
    const h = ipcHarness(true);
    h.service.events = [];
    h.confirm.mockResolvedValue({ response: 1 });
    const plan = { slots: [{ start: at(1, 0), end: at(1, 60) }] };
    expect(await h.call('reserveFocusPlan', plan)).toMatchObject({ created: 1 });
    await expect(h.call('reserveFocusPlan', plan)).rejects.toThrow(/Время занято/);
});
