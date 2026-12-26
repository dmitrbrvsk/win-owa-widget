import { expect, it, vi } from 'vitest';

import { scheduleReply } from '../src/main/owa/vacation-reply';
import { type CalendarEvent } from '../src/shared/types';
import {
    declineSelected,
    myRole,
    returnSlot,
    vacationMeetings,
    vacationRange,
    validateReply,
} from '../src/shared/vacation';

const meeting: CalendarEvent = {
    id: 'review',
    accountId: 'work',
    title: 'Review',
    start: '2027-01-11T10:00:00+03:00',
    end: '2027-01-11T11:00:00+03:00',
    platform: 'generic',
    isAllDay: false,
    isRecurring: false,
    isCancelled: false,
    isOrganizer: false,
    responseType: 'accepted',
    categories: [],
};

const today = new Date(2027, 0, 11);
const options = { first: '2027-01-11', last: '2027-01-15', message: 'Back & ready' };
const reply = validateReply(options, today);
it('uses inclusive local dates and finds a verified Monday slot after Friday', () => {
    const { start, end } = vacationRange(options.first, options.last, today)!;
    expect(end).toEqual(new Date(2027, 0, 16));
    expect(vacationRange('2027-02-29', '2027-03-01', today)).toBeUndefined();
    expect(vacationRange('2027-01-10', '2027-03-01', today)).toBeUndefined();
    expect(vacationRange('2027-01-11', '2028-03-01', today)).toBeUndefined();
    expect(
        vacationMeetings(
            [
                meeting,
                { ...meeting, start: end.toISOString() },
                { ...meeting, end: start.toISOString() },
                { ...meeting, isCancelled: true },
                { ...meeting, responseType: 'declined' },
            ],
            start,
            end,
        ),
    ).toEqual([meeting]);
    const work = { startHour: 9, endHour: 18 };
    expect(returnSlot([], end, work, () => true)?.start).toBe(
        new Date(2027, 0, 18, 9).toISOString(),
    );
    expect(returnSlot([], end, work, () => false)).toBeUndefined();
    expect(
        myRole({
            self: 'A@org.ru',
            attendees: [{ email: 'a@org.ru', name: 'A', kind: 'optional', response: 'accepted' }],
        }),
    ).toBe('optional');
    expect(myRole({ attendees: [] })).toBeUndefined();
});
it('stops on cancel or unmount and never declines own meetings', async () => {
    const list = [1, 2, 3, 4].map((n) => ({
        ...meeting,
        id: String(n),
        isOrganizer: n === 1,
        changeKey: 'a',
        responseType: 'accepted' as const,
    }));
    const run = {
        send: vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false),
        done: vi.fn(),
        active: () => true,
    };
    const ids = new Set(list.map((e) => e.id));
    await declineSelected(list, ids, 'away', run);
    expect(run.done.mock.calls).toEqual([['2']]);
    await declineSelected(list, ids, 'away', { ...run, active: () => false });
    expect(run.send).toHaveBeenCalledTimes(2);
});
it.each(['', '<a>', '\u202Euser', 'x'.repeat(1001)])('rejects invalid reply %#', (message) => {
    expect(() => validateReply({ ...options, message }, today)).toThrow();
});
function response(op: string, state: string, code = 'NoError') {
    return {
        text: () =>
            `<s:Envelope><s:Body><m:${op}UserOofSettingsResponse><m:ResponseMessage ResponseClass="Success"><m:ResponseCode>${code}</m:ResponseCode></m:ResponseMessage><t:OofSettings><t:OofState>${state}</t:OofState></t:OofSettings></m:${op}UserOofSettingsResponse></s:Body></s:Envelope>`,
    };
}
it('checks current OOF settings then schedules internal replies only', async () => {
    const ews = vi
        .fn()
        .mockResolvedValueOnce(response('Get', 'Disabled'))
        .mockResolvedValue(response('Set', 'Scheduled'));
    const guard = vi.fn();
    await scheduleReply({ ews }, 'a@example.org', reply, guard);
    expect(ews.mock.calls[1][0]).toContain('<t:ExternalAudience>None</t:ExternalAudience>');
    expect(ews.mock.calls[1][0]).toContain('Back &amp; ready');
    expect(ews.mock.calls[1][4]).toEqual({ check: guard });
    expect(guard).toHaveBeenCalledTimes(2);
});
it.each(['Enabled', 'Scheduled', 'Unknown'])(
    'keeps existing or unreadable %s settings intact',
    async (state) => {
        const ews = vi.fn().mockResolvedValue(response('Get', state));
        await expect(scheduleReply({ ews }, 'a@example.org', reply, vi.fn())).rejects.toThrow();
        expect(ews).toHaveBeenCalledTimes(1);
    },
);
it('does not send a write after loss of access', async () => {
    const ews = vi.fn().mockResolvedValue(response('Get', 'Disabled', 'ErrorAccessDenied'));
    await expect(scheduleReply({ ews }, 'a@example.org', reply, vi.fn())).rejects.toThrow();
    await expect(scheduleReply({ ews }, 'broken', reply, vi.fn())).rejects.toThrow();
    expect(ews).toHaveBeenCalledTimes(1);
});
