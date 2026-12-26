import { describe, expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import { calendarItemSoap, verifiedCalendarItem } from '../src/main/owa/occurrence';
import { type EditMeetingInput } from '../src/shared/types';

import { ipcHarness } from './ipcSecurityHarness';

describe('saving a verified occurrence through IPC', () => {
    function fixture(
        cachedKey = 'draft-key',
        serverKey = cachedKey,
        isRecurring = true,
        serverOccurrence = true,
    ) {
        const h = ipcHarness(false);
        const start = Date.now() + 24 * 60 * 60_000;
        const times = {
            start: new Date(start).toISOString(),
            end: new Date(start + 30 * 60_000).toISOString(),
        };
        h.service.events = [
            {
                ...demoEvents()[2],
                ...times,
                id: 'AAMk1',
                title: 'Повтор встречи',
                changeKey: cachedKey,
                isOrganizer: true,
                isRecurring,
            },
        ];
        const updateMeeting = vi.fn(async () => {});
        h.mockCalendar({
            client: {
                fetchDetails: async () => ({ attendees: [] }),
                fetchCalendarView: async () => [],
                verifyCalendarItem: async () => ({
                    changeKey: serverKey,
                    occurrence: serverOccurrence,
                }),
                updateMeeting,
            },
        });
        const draft: EditMeetingInput = {
            ...times,
            id: h.service.events[0].id,
            title: 'Новая тема',
            location: '',
            body: '',
            requiredAttendees: [],
            optionalAttendees: [],
            recurrence: { kind: 'none' },
        };
        return { ...h, draft, updateMeeting };
    }

    it('refuses to open or save when Exchange confirms a newer version than the cached fields', async () => {
        const h = fixture('draft-key', 'server-key');
        await expect(h.call('openEditMeeting', h.draft.id)).rejects.toThrow(/Встреча изменилась/);
        await expect(h.call('editMeeting', h.draft, 'draft-key')).rejects.toThrow(
            /Встреча изменилась/,
        );
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.updateMeeting).not.toHaveBeenCalled();
    });

    it('refuses a stale or missing draft version even after the cache catches up with Exchange', async () => {
        const h = fixture('server-key');
        await expect(h.call('editMeeting', h.draft, 'draft-key')).rejects.toThrow(
            /Встреча изменилась/,
        );
        await expect(h.call('editMeeting', h.draft)).rejects.toThrow(/Встреча изменилась/);
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.updateMeeting).not.toHaveBeenCalled();
    });

    it('checks Exchange even when OWA lacks recurrence metadata and prevents a master update', async () => {
        const h = fixture('draft-key', 'draft-key', false);
        const verifyCalendarItem = vi.fn(async () => {
            throw new Error('Изменение серии заблокировано');
        });
        h.mockCalendar({
            client: {
                fetchDetails: async () => ({ attendees: [] }),
                verifyCalendarItem,
                updateMeeting: h.updateMeeting,
            },
        });
        h.confirm.mockResolvedValue({ response: 1 });
        await expect(h.call('openEditMeeting', h.draft.id)).rejects.toThrow(/Изменение серии/);
        await expect(h.call('editMeeting', h.draft)).rejects.toThrow(/Изменение серии/);
        expect(verifyCalendarItem).toHaveBeenCalledTimes(2);
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.updateMeeting).not.toHaveBeenCalled();
    });

    it('opens an occurrence safely even when OWA omitted its recurrence metadata', async () => {
        const h = fixture('draft-key', 'draft-key', false);
        await h.call('openEditMeeting', h.draft.id);
        expect(await h.callFrom(h.windows[0], 'getCreatePrefill')).toMatchObject({
            editRecurring: true,
            editChangeKey: 'draft-key',
        });
    });

    it('does not expose an edit draft if privacy mode starts while the meeting is loading', async () => {
        const h = fixture();
        const loading = Promise.withResolvers<void>();
        const fetchDetails = vi.fn(async () => {
            await loading.promise;
            return { attendees: [] };
        });
        h.mockCalendar({
            client: {
                verifyCalendarItem: async () => ({ changeKey: 'draft-key', occurrence: true }),
                fetchDetails,
            },
        });
        const opening = h.call('openEditMeeting', h.draft.id);
        await vi.waitFor(() => expect(fetchDetails).toHaveBeenCalledOnce());
        h.service.setPrivacyMode(true);
        loading.resolve();
        await opening;
        await h.call('openEditMeeting', h.draft.id);
        expect(fetchDetails).toHaveBeenCalledOnce();
        expect(h.windows).toHaveLength(0);
    });

    it('allows a confirmed single meeting to be edited without an occurrence draft key', async () => {
        const h = fixture('draft-key', 'draft-key', false, false);
        h.confirm.mockResolvedValue({ response: 1 });
        await expect(h.call('editMeeting', h.draft)).resolves.toHaveProperty('status', 'updated');
        expect(h.updateMeeting).toHaveBeenCalledOnce();
    });

    it('updates only changed fields using the verified draft version', async () => {
        const h = fixture();
        h.confirm.mockResolvedValue({ response: 1 });
        await expect(h.call('editMeeting', h.draft, 'draft-key')).resolves.toEqual({
            status: 'updated',
            invited: 0,
        });
        expect(h.updateMeeting).toHaveBeenCalledOnce();
        expect(h.updateMeeting).toHaveBeenCalledWith(
            expect.objectContaining({ occurrence: true, changeKey: 'draft-key' }),
            h.draft,
            ['title'],
        );
    });
});

const answer = (kind: string, id = 'instance') =>
    `<s:Envelope><s:Body><m:GetItemResponse><m:ResponseMessages><m:GetItemResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode><m:Items><t:CalendarItem><t:ItemId Id="${id}" ChangeKey="fresh"/><t:CalendarItemType>${kind}</t:CalendarItemType></t:CalendarItem></m:Items></m:GetItemResponseMessage></m:ResponseMessages></m:GetItemResponse></s:Body></s:Envelope>`;
it('verifies individual items and refuses a master, unknown type or mismatched response', () => {
    expect(calendarItemSoap('a&b')).toContain('Id="a&amp;b"');
    expect(verifiedCalendarItem(answer('Occurrence'), 'instance')).toEqual({
        changeKey: 'fresh',
        occurrence: true,
    });
    expect(verifiedCalendarItem(answer('Exception'), 'instance')).toEqual({
        changeKey: 'fresh',
        occurrence: true,
    });
    expect(verifiedCalendarItem(answer('Single'), 'instance')).toEqual({
        changeKey: 'fresh',
        occurrence: false,
    });
    expect(() => verifiedCalendarItem(answer(''), 'instance')).toThrow();
    expect(() =>
        verifiedCalendarItem(
            answer('Single').replace(
                '</t:CalendarItemType>',
                '</t:CalendarItemType><t:CalendarItemType>Occurrence</t:CalendarItemType>',
            ),
            'instance',
        ),
    ).toThrow();
    expect(() =>
        verifiedCalendarItem(
            answer('Occurrence')
                .replace('<m:Items>', '<m:Items><m:Extra>')
                .replace('</m:Items>', '</m:Extra></m:Items>'),
            'instance',
        ),
    ).toThrow();
    expect(() => verifiedCalendarItem(answer('RecurringMaster'), 'instance')).toThrow();
    expect(() => verifiedCalendarItem(answer('Occurrence', 'other'), 'instance')).toThrow();
    expect(() => verifiedCalendarItem(answer('Occurrence').slice(0, -20), 'instance')).toThrow();
});
