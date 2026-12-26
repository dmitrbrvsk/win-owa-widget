import { expect, it, vi } from 'vitest';

import { RequestGate } from '../src/main/limits';
import { findFreeSlots, nextHalfHour } from '../src/main/mcp/free-slots';
import { changedFields } from '../src/main/owa/ews-changes';
import { htmlToText } from '../src/main/owa/html-text';
import { windowsTimezoneId } from '../src/main/owa/timezone';
import { SerialQueue } from '../src/main/serial-queue';
import { formFromPrefill, originalMeeting } from '../src/renderer/create-form-state';
import { diffEvents } from '../src/shared/changes';
import { freeWindows } from '../src/shared/free-time';
import { invitationChecks } from '../src/shared/invitation-checks';
import { duplicateDraft } from '../src/shared/meeting-extras';
import { slotRange, withDuration, withEnd, withStart } from '../src/shared/meeting-form';
import { meetingInsights } from '../src/shared/meeting-insights';
import { detectMeetingUrl } from '../src/shared/meeting-url';
import { privateEvent } from '../src/shared/privacy';
import { meetingStats, statsPeriod } from '../src/shared/stats';
import { type AvailabilityRequest, type Snapshot } from '../src/shared/types';
import { assertBodyLength, parseEditMeeting, parseRecurrence } from '../src/shared/validate';

import { event, remote, setup } from './calendarFixture';

const local = (day: number, hour = 0, minute = 0) => new Date(2027, 0, day, hour, minute);
const at = (day: number, hour = 0, minute = 0) => local(day, hour, minute).toISOString();
const invitation = { ...event, isOrganizer: false, responseType: 'notResponded' as const };

it('keeps an answer given while an older sync is still running, then asks the server again', async () => {
    const { service } = setup(invitation);
    await service.syncNow();
    const slow = Promise.withResolvers<unknown>();
    remote.fetchCalendarView.mockReset();
    remote.fetchCalendarView.mockReturnValueOnce(slow.promise);
    remote.fetchCalendarView.mockResolvedValue([{ ...invitation, responseType: 'declined' }]);
    const running = service.syncNow('auto');
    await vi.advanceTimersByTimeAsync(0);

    await service.respond(invitation.id, 'accept');
    await vi.advanceTimersByTimeAsync(1600);
    slow.resolve([invitation]);
    await running;
    const afterOldSync = service.events[0].responseType;
    await vi.advanceTimersByTimeAsync(0);

    expect(afterOldSync).toBe('accepted');
    expect(remote.fetchCalendarView).toHaveBeenCalledTimes(2);
    expect(service.events[0].responseType).toBe('declined'); // the server has the last word
});

it('runs simultaneous availability requests in turn and refuses a flood', async () => {
    const queue = new SerialQueue(1);
    const gate = new RequestGate(1, 30);
    const task = async () => {
        const release = gate.enter();
        await Promise.resolve();
        release();
        return 'ok';
    };
    const results = await Promise.allSettled([queue.run(task), queue.run(task), queue.run(task)]);

    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    await expect(queue.run(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(queue.run(task)).resolves.toBe('ok');
});

it('does not announce old invitations that the moving period has just reached', () => {
    const known = { ...event, id: 'known', start: at(11, 10), end: at(11, 11) };
    const far = { ...invitation, id: 'far', start: at(22, 10), end: at(22, 11) };
    const near = { ...invitation, id: 'near', start: at(11, 9), end: at(11, 10) };
    const ids = (until: Date) =>
        diffEvents([known], [known, far, near], local(10), until).map((c) => c.event.id);

    expect(ids(local(22))).toEqual(['near']);
    expect(ids(local(23))).toEqual(['far', 'near']);
});

it.each([
    ['https://zoom.us/j/123?pwd=x', 'zoom'],
    ['https://us02web.zoom.us/my/ivan', 'zoom'],
    ['https://teams.microsoft.com/meet/2345?p=abc', 'teams'],
    ['https://acme.webex.com/acme/j.php?MTID=m123', 'webex'],
])('recognises %s', (url, platform) => {
    expect(detectMeetingUrl(`Join: ${url}`)).toEqual({ url, platform });
});

it.each(['https://evilzoom.us/j/1', 'https://zoom.us.evil.example/j/1', 'https://zoom.us/pricing'])(
    'does not take %s for a call',
    (url) => {
        expect(detectMeetingUrl(url)).toBeNull();
    },
);

it.each([
    [at(11, 10), at(13, 18)],
    [at(11, 18), at(13, 10)],
    [at(11, 10), at(13, 10)],
    [at(11, 10), at(12, 10)],
])('keeps the length of a meeting longer than a day (%s - %s)', (start, end) => {
    const { slot } = formFromPrefill({ editId: 'x', title: 't', start, end });
    const length = Date.parse(end) - Date.parse(start);
    const moved = slotRange(withStart(slot, '11:15'))!;

    expect(slotRange(slot)).toEqual({ start: new Date(start), end: new Date(end) });
    expect(moved.end.getTime() - moved.start.getTime()).toBe(length);
    expect(withDuration(slot, 30)).not.toHaveProperty('extraDays');
});

it('changes only the clock time of the end of a long meeting', () => {
    const { slot } = formFromPrefill({ start: at(11, 10), end: at(13, 18) });

    expect(slotRange(withEnd(slot, '17:00'))!.end).toEqual(local(13, 17));
});

it.each([
    [at(11, 10), at(13, 18), ['09:00'], at(13, 9)],
    [at(11, 10), at(13, 9), ['11:00'], at(13, 11)],
    [at(11, 10), at(13, 9), ['10:00'], at(13, 10)],
    // Typing passes through other times and an empty field.
    [at(11, 10), at(12, 10), ['01:00', '', '11:00'], at(12, 11)],
    [at(11, 10), at(13, 18), ['', '01:00', '17:00'], at(13, 17)],
])('keeps the last day of a long meeting (%s - %s, typed %j)', (start, end, typed, expected) => {
    const { slot } = formFromPrefill({ start, end });
    const edited = typed.reduce(withEnd, slot);

    expect(slotRange(edited)).toEqual({ start: new Date(start), end: new Date(expected) });
    const moved = slotRange(withStart(withStart(edited, ''), '08:00'))!;
    expect(moved.end.getTime() - moved.start.getTime()).toBe(
        Date.parse(expected) - Date.parse(start),
    );
});

it('leaves an ordinary meeting free to end on the same or the next day', () => {
    const { slot } = formFromPrefill({ start: at(11, 22), end: at(12, 1) });

    expect(slotRange(withEnd(slot, '23:00'))!.end).toEqual(local(11, 23));
    expect(slotRange(withEnd(slot, '02:00'))!.end).toEqual(local(12, 2));
});

const before = {
    id: 'id',
    title: 'Sync  plan',
    start: at(11, 9),
    end: at(11, 10),
    location: 'A  B',
    body: `line\r\n${'x'.repeat(21_000)}`,
    requiredAttendees: [],
    optionalAttendees: [],
};
it('edits the title of a meeting with a long description without resending the rest', () => {
    const after = parseEditMeeting({ ...before, title: 'New' }, local(1));

    expect(changedFields(before, after)).toEqual(['title']);
    expect(changedFields(before, parseEditMeeting(before, local(1)))).toEqual([]);
    expect(() => assertBodyLength(after.body)).toThrow('не длиннее');
});

it('notices that the computer moved to another time zone', async () => {
    vi.stubEnv('TZ', 'Europe/Moscow');
    const home = await windowsTimezoneId();
    vi.stubEnv('TZ', 'Asia/Yekaterinburg');
    const away = await windowsTimezoneId();
    vi.unstubAllEnvs();

    expect([home, away]).toEqual(['Russian Standard Time', 'Ekaterinburg Standard Time']);
});

it('does not call guests busy because of the very meeting being edited', async () => {
    const guest = 'a@x.ru';
    const form = formFromPrefill({ editId: 'm', title: 't', attendees: [guest] });
    const original = originalMeeting(form, [
        { ...event, id: 'm', start: at(11, 9), end: at(11, 10) },
    ]);
    const snap = {
        settings: { workdayStartHour: 0, workdayEndHour: 24, account: { username: 'me@x.ru' } },
    } as Snapshot;
    const check = (digits: string, end = at(11, 10)) =>
        invitationChecks(
            {
                ...before,
                end,
                body: 'agenda',
                requiredAttendees: [guest],
                recurrence: { kind: 'none' },
            },
            snap,
            async (r: AvailabilityRequest) => ({
                start: r.start,
                end: r.end,
                slotMinutes: 30,
                people: [{ email: guest, digits }],
            }),
            true,
            original,
        );

    expect(await check('22')).toEqual([]);
    expect(await check('222', at(11, 10, 30))).toEqual([
        `Заняты обязательные участники · ${guest}`,
    ]);
    expect(await check('33')).toEqual([`Нет на работе · ${guest}`]);
    expect(originalMeeting(formFromPrefill({}), [])).toBeUndefined();
});

it('copies a meeting for its other people, not for me', () => {
    const person = (email: string, response: 'accepted' | 'organizer' = 'accepted') => ({
        name: email,
        email,
        kind: 'required' as const,
        response,
    });
    const attendees = [person('boss@x.ru', 'organizer'), person('Me@x.ru'), person('ann@x.ru')];
    const details = { attendees, self: 'me@x.ru' };
    const theirs = { ...invitation, organizerEmail: 'boss@x.ru' };

    expect(duplicateDraft(theirs, details, new Date()).attendees).toEqual([
        'boss@x.ru',
        'ann@x.ru',
    ]);
    expect(duplicateDraft(event, details, new Date()).attendees).toEqual(['ann@x.ru']);
});

it('keeps the same free time in privacy mode', () => {
    const free = { ...event, showAs: 'free' as const, start: at(11, 10), end: at(11, 16) };
    const windows = (e: typeof event) =>
        freeWindows([e], local(11), { startHour: 9, endHour: 18 }, local(10));

    expect(windows(privateEvent(free))).toEqual(windows(free));
    expect(privateEvent(free).title).toBe('Свободно');
    expect(privateEvent(free, 'en').title).toBe('Free');
});

it('offers MCP slots on the half hour', () => {
    const start = nextHalfHour(local(11, 10, 7).getTime() + 31_123);
    const [slot] = findFreeSlots(
        {
            start: new Date(start).toISOString(),
            end: at(12),
            slotMinutes: 30,
            people: [{ email: 'a', digits: '0'.repeat(48) }],
        },
        start,
        local(12).getTime(),
        30,
    );

    expect(slot.start).toBe(at(11, 10, 30));
    expect(nextHalfHour(local(11, 10, 45).getTime())).toBe(local(11, 11).getTime());
    expect(nextHalfHour(local(11, 10, 30).getTime())).toBe(local(11, 10, 30).getTime());
});

it('flags attendee lists with people who have no address and leaves the organizer out', async () => {
    const { service } = setup();
    await service.syncNow();
    remote.fetchDetails.mockResolvedValue({
        attendees: [
            { kind: 'required', email: 'boss@x.ru', response: 'organizer' },
            { kind: 'required', email: 'ann@x.ru', response: 'accepted' },
            { kind: 'optional', name: 'Room', response: 'accepted' },
        ],
    });

    expect(await service.meetingBefore('id')).toMatchObject({
        requiredAttendees: ['ann@x.ru'],
        withoutEmail: ['optional'],
    });
});

it('reads typographic entities and keeps the text after a page header', () => {
    expect(htmlToText('<p>&laquo;План&raquo; &mdash; 10&hellip; &#X41;</p>')).toBe(
        '«План» — 10… A',
    );
    expect(htmlToText('<head><title>x</title></head><header>h</header><p>tail</p>')).toBe('htail');
});

it('lets an afternoon series end on its first day', () => {
    const until = (date: string) =>
        parseRecurrence({ kind: 'daily', end: { kind: 'until', date } }, +local(9, 15), local(1));

    expect(until('2027-01-09')).toMatchObject({ kind: 'daily' });
    expect(() => until('2027-01-08')).toThrow('раньше');
});

it('counts the same meetings in the statistics and in Meeting Insights', () => {
    const period = statsPeriod('thisWeek', local(13));
    const events = [event, { ...event, id: 'free', showAs: 'free' as const }];
    const workday = { workdayStartHour: 9, workdayEndHour: 18 };
    const insights = meetingInsights(events, period, workday);

    expect(meetingStats(events, period, workday).meetings).toBe(1);
    expect(insights.singleMeetings + insights.recurringMeetings).toBe(1);
});
