import { describe, expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import { EMPTY_MEETING } from '../src/shared/meetingExtras';
import { type Snapshot } from '../src/shared/types';

import { ipcHarness } from './ipcSecurityHarness';

function rescheduleFixture(serverKey = 'key') {
    const h = ipcHarness(false);
    const start = Date.now() + 24 * 3_600_000;
    const event = {
        ...demoEvents()[2],
        id: 'one',
        title: 'Private meeting',
        start: new Date(start).toISOString(),
        end: new Date(start + 3_600_000).toISOString(),
        changeKey: 'key',
        isOrganizer: true,
        isRecurring: false,
        isAllDay: false,
        showAs: 'tentative' as const,
        isPrivate: true,
    };
    h.service.events = [event];
    const updateMeeting = vi.fn(async () => {});
    Object.assign(h.service, {
        client: {
            fetchDetails: async () => ({ attendees: [], bodyText: 'Preserve this body' }),
            fetchCalendarView: async () => [],
            verifyCalendarItem: async () => ({ changeKey: serverKey, occurrence: false }),
            updateMeeting,
        },
    });
    const input = {
        id: event.id,
        expectedChangeKey: 'key',
        start: new Date(start + 3_600_000).toISOString(),
        end: new Date(start + 7_200_000).toISOString(),
    };
    return { ...h, input, event, updateMeeting };
}

describe('reschedule IPC', () => {
    it('never sends a time change after cancellation or with an obsolete server version', async () => {
        const stale = rescheduleFixture('new-version');
        await expect(stale.call('rescheduleMeeting', stale.input)).rejects.toThrow(
            /Встреча изменилась/,
        );
        expect(stale.confirm).not.toHaveBeenCalled();
        const h = rescheduleFixture();
        expect(await h.call('rescheduleMeeting', h.input)).toEqual({ status: 'cancelled' });
        expect(h.updateMeeting).not.toHaveBeenCalled();
    });
    it('preserves the description, privacy and show-as state and uses version-conflict protection', async () => {
        const h = rescheduleFixture();
        h.confirm.mockResolvedValue({ response: 1 });
        expect(
            await h.call('rescheduleMeeting', {
                ...h.input,
                title: 'Injected replacement',
                body: 'Injected',
            }),
        ).toMatchObject({ status: 'updated' });
        expect(h.updateMeeting).toHaveBeenCalledWith(
            expect.objectContaining({ occurrence: true, changeKey: 'key' }),
            expect.objectContaining({
                title: 'Private meeting',
                body: 'Preserve this body',
                isPrivate: true,
                showAs: 'tentative',
            }),
            ['start', 'end'],
        );
    });
    it('blocks a privacy change while the native confirmation is open', async () => {
        const h = rescheduleFixture();
        h.confirm.mockImplementation(async () => {
            await h.call('setPrivacyMode', true);
            return { response: 1 };
        });
        await expect(h.call('rescheduleMeeting', h.input)).rejects.toThrow();
        expect(h.updateMeeting).not.toHaveBeenCalled();
    });
    it('refuses another person’s event', async () => {
        const h = rescheduleFixture();
        h.service.events = [{ ...h.event, isOrganizer: false }];
        await expect(h.call('rescheduleMeeting', h.input)).rejects.toThrow();
        expect(h.confirm).not.toHaveBeenCalled();
    });
});

describe('preparation data and pinned links', () => {
    async function fixture() {
        const h = ipcHarness(true);
        await h.service.syncNow();
        const snap = await h.call<Snapshot>('getSnapshot');
        return { ...h, account: snap.participantGroups.account, id: snap.events[0].id };
    }
    it('returns local notes and links but blocks other-account and privacy reads', async () => {
        const h = await fixture();
        await h.call('setNote', h.id, 'Local preparation');
        const links = [{ title: 'Agenda', url: 'https://docs.example.com/agenda' }];
        await h.call(
            'saveMeetingExtras',
            h.account,
            h.id,
            { ...EMPTY_MEETING, links },
            EMPTY_MEETING,
        );
        expect(await h.call('getPreparation', h.account, h.id)).toMatchObject({
            note: 'Local preparation',
            extras: { links },
        });
        await expect(h.call('getPreparation', 'wrong-account', h.id)).rejects.toThrow();
        await h.call('setPrivacyMode', true);
        await expect(h.call('getPreparation', h.account, h.id)).rejects.toThrow();
    });
    it('requires native consent to open an explicitly saved HTTPS link', async () => {
        const h = await fixture();
        const link = { title: 'Agenda', url: 'https://docs.example.com/agenda' };
        await h.call(
            'saveMeetingExtras',
            h.account,
            h.id,
            { ...EMPTY_MEETING, links: [link] },
            EMPTY_MEETING,
        );
        await h.call('openPreparationLink', h.account, h.id, link.url);
        expect(h.opened).not.toHaveBeenCalled();
        h.confirm.mockResolvedValue({ response: 1 });
        await h.call('openPreparationLink', h.account, h.id, link.url);
        expect(h.opened).toHaveBeenCalledWith(link.url);
        await expect(
            h.call('openPreparationLink', h.account, h.id, 'https://other.example.com/'),
        ).rejects.toThrow();
        await expect(
            h.call(
                'saveMeetingExtras',
                h.account,
                h.id,
                { ...EMPTY_MEETING, links: [{ title: '', url: 'file:///secret' }] },
                EMPTY_MEETING,
            ),
        ).rejects.toThrow();
    });
});

describe('weekly focus native entry point', () => {
    function fixture(unavailable: boolean) {
        const h = ipcHarness(false);
        const availability = vi.fn(async () => {
            if (unavailable) throw new Error('занятость неизвестна');
            return [];
        });
        Object.assign(h.service, { client: { fetchCalendarView: availability } });
        const createMeeting = vi.spyOn(h.service, 'createMeeting').mockResolvedValue();
        const start = new Date();
        start.setDate(start.getDate() + 1);
        start.setHours(10, 0, 0, 0);
        while (start.getDay() === 0 || start.getDay() === 6) start.setDate(start.getDate() + 1);
        const input = {
            slots: [
                {
                    start: start.toISOString(),
                    end: new Date(start.getTime() + 3_600_000).toISOString(),
                },
            ],
        };
        return { ...h, input, availability, createMeeting };
    }
    it('blocks unknown availability before asking or sending', async () => {
        const h = fixture(true);
        await expect(h.call('reserveFocusPlan', h.input)).rejects.toThrow(/занятость неизвестна/);
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.createMeeting).not.toHaveBeenCalled();
    });
    it('rechecks after consent, creates only personal appointments and blocks privacy', async () => {
        const h = fixture(false);
        h.confirm.mockResolvedValue({ response: 1 });
        expect(await h.call('reserveFocusPlan', h.input)).toEqual({
            status: 'created',
            created: 1,
            attempted: 1,
            total: 1,
        });
        expect(h.availability).toHaveBeenCalledTimes(2);
        expect(h.createMeeting).toHaveBeenCalledWith(
            expect.objectContaining({
                requiredAttendees: [],
                optionalAttendees: [],
                isPrivate: true,
                showAs: 'busy',
            }),
        );
        await h.call('setPrivacyMode', true);
        await expect(h.call('reserveFocusPlan', h.input)).rejects.toThrow();
    });
});
