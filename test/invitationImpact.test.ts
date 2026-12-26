import { expect, it } from 'vitest';

import { invitationImpact } from '../src/shared/invitation-impact';
import { type CalendarEvent } from '../src/shared/types';

// The tests run in Europe/Moscow (see globalSetup): wall-clock times below are Moscow times.
const day = new Date(2026, 9, 26); // Monday
const at = (hhmm: string, d = day) => {
    const [h, m] = hhmm.split(':').map(Number);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
};
let n = 0;
function ev(s: string, e: string, extra: Partial<CalendarEvent> = {}): CalendarEvent {
    n += 1;
    return {
        id: `e${n}`,
        title: `Встреча ${n}`,
        start: at(s).toISOString(),
        end: at(e).toISOString(),
        isAllDay: false,
        platform: 'generic',
        isCancelled: false,
        isOrganizer: false,
        responseType: 'accepted',
        categories: [],
        isRecurring: false,
        ...extra,
    };
}
const hours = { startHour: 10, endHour: 18 };
const assess = (invite: CalendarEvent, others: CalendarEvent[] = []) =>
    invitationImpact(invite, [invite, ...others], hours, at('08:00'));
it('compares with and without the unanswered invitation across all calendars', () => {
    const invite = ev('14:45', '15:15', { responseType: 'notResponded' });
    expect(assess(invite, [ev('10:00', '14:00'), ev('16:00', '18:00')])).toMatchObject({
        before: 75,
        after: 81,
        week: [15, 16],
        split: { total: 120, left: 45, right: 45 },
        alternative: { start: at('14:00').toISOString(), end: at('14:30').toISOString() },
    });
});
it('counts overlapping time once and ignores free and cancelled events', () => {
    const invite = ev('11:00', '13:30');
    expect(
        assess(invite, [
            ev('10:00', '12:00', { id: invite.id, accountId: 'other' }),
            ev('14:00', '17:00', { isCancelled: true }),
            ev('09:00', '20:00', { showAs: 'free' }),
        ]),
    ).toMatchObject({ before: 25, after: 44, lunch: true, stretch: 210, alternative: undefined });
    expect(assess(ev('17:00', '19:00'))).toMatchObject({ outside: true, after: 13 });
    expect(assess(ev('10:00', '11:00', { showAs: 'free' }))).toBeUndefined();
    expect(assess(ev('10:00', '11:00', { isAllDay: true }))).toBeUndefined();
    expect(
        assess(ev('10:00', '11:00', { end: at('10:00', new Date(2026, 9, 27)).toISOString() })),
    ).toBeUndefined();
});

it.each(['13:00', '14:00'])(
    'finds the stretch containing the invite despite the earlier run until %s',
    (end) => {
        const invite = ev('17:00', '18:00', { responseType: 'notResponded' });
        expect(assess(invite, [ev('10:00', end), ev('15:00', '17:00')])?.stretch).toBe(180);
    },
);

it('rounds weekly load once after summing busy minutes across days', () => {
    const invite = ev('10:00', '10:30', { responseType: 'notResponded' });
    const tuesday = new Date(2026, 9, 27);
    const other = ev('10:00', '10:30', {
        start: at('10:00', tuesday).toISOString(),
        end: at('10:30', tuesday).toISOString(),
    });
    // 30 and 60 minutes out of 2400 are 1.25% and 2.5%.
    expect(assess(invite, [other])?.week).toEqual([1, 3]);
});
