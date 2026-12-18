import { afterEach, describe, expect, it, vi } from 'vitest';

import { changedFields, createMeetingSoap, updateMeetingSoap } from '../src/main/owa/ewsMeeting';
import { mapCalendarItem } from '../src/main/owa/parse';
import { availabilityFromEvents } from '../src/shared/availability';
import { droppedTime, previousOccurrence, weeklyFocusSlots } from '../src/shared/calendarPlanning';
import { freeWindows } from '../src/shared/freeTime';
import { allDayRange } from '../src/shared/meetingOptions';
import { type CalendarEvent, type Snapshot } from '../src/shared/types';
import { parseCreateMeeting, sanitizeEvents } from '../src/shared/validate';

const day = new Date(2026, 11, 14);
const at = (hour: number, minute = 0) => new Date(2026, 11, 14, hour, minute);
const work = { startHour: 9, endHour: 18 };
const event = (extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
    id: 'one',
    title: 'Meeting',
    start: at(10).toISOString(),
    end: at(11).toISOString(),
    changeKey: 'key',
    isAllDay: false,
    isOrganizer: true,
    isCancelled: false,
    isRecurring: false,
    responseType: 'organizer',
    platform: 'generic',
    categories: [],
    ...extra,
});
const snapshot = (events: CalendarEvent[] = []): Snapshot =>
    ({
        events,
        sync: { phase: 'ok', lastSuccess: at(8).toISOString() },
        demo: false,
        settings: { workdayStartHour: 9, workdayEndHour: 18, syncIntervalMinutes: 5 },
    }) as Snapshot;
const input = () => ({
    title: 'Vacation',
    start: day.toISOString(),
    end: new Date(2027, 0, 3).toISOString(),
    requiredAttendees: [],
    optionalAttendees: [],
    location: '',
    body: '',
    recurrence: { kind: 'none' },
});
afterEach(() => vi.unstubAllEnvs());

describe('all-day events and Exchange options', () => {
    it('uses an exclusive next-day midnight for an inclusive date selection', () => {
        const range = allDayRange('2026-12-14', '2027-01-02')!;
        expect(range).toEqual({ start: day, end: new Date(2027, 0, 3) });
        expect(allDayRange('2026-02-30', '2026-03-01')).toBeNull();
        expect(allDayRange('2026-12-14', '2026-12-13')).toBeNull();
    });
    it('preserves local days across spring daylight saving instead of adding 24 hours', () => {
        vi.stubEnv('TZ', 'Europe/Berlin');
        const range = allDayRange('2026-03-29', '2026-03-29')!;
        expect(range.end.getTime() - range.start.getTime()).toBe(23 * 3_600_000);
        expect(range.end.getHours()).toBe(0);
    });
    it('allows vacation longer than a week, refuses timed long events and non-midnight all-day boundaries', () => {
        expect(
            parseCreateMeeting({ ...input(), isAllDay: true, showAs: 'oof', isPrivate: true }, day),
        ).toMatchObject({ isAllDay: true, showAs: 'oof', isPrivate: true });
        expect(() => parseCreateMeeting(input(), day)).toThrow(/7/);
        expect(() =>
            parseCreateMeeting({ ...input(), isAllDay: true, start: at(10).toISOString() }, day),
        ).toThrow(/полночь/);
        expect(() => parseCreateMeeting({ ...input(), showAs: '<xml/>' }, day)).toThrow();
        expect(() =>
            parseCreateMeeting(
                { ...input(), isAllDay: true, end: new Date(2027, 11, 16).toISOString() },
                day,
            ),
        ).toThrow(/длиннее года/);
        expect(() => parseCreateMeeting({ ...input(), isPrivate: 'true' }, day)).toThrow();
    });
    it('requires a valid time zone to create or move all-day events', () => {
        const meeting = parseCreateMeeting({ ...input(), isAllDay: true }, day);
        const before = { ...meeting, id: 'one' };
        for (const zone of [undefined, '', '<bad>']) {
            expect(() => createMeetingSoap(meeting, zone)).toThrow(/часовой пояс/);
            expect(() => updateMeetingSoap(before, before, ['start', 'end'], zone)).toThrow(
                /часовой пояс/,
            );
        }
    });
    it('writes typed sensitivity/all-day/status fields in schema order and includes them in an edit', () => {
        const meeting = parseCreateMeeting(
            { ...input(), isAllDay: true, showAs: 'oof', isPrivate: true },
            day,
        );
        const soap = createMeetingSoap(meeting, 'Russian Standard Time');
        expect(soap).toContain('<t:Sensitivity>Private</t:Sensitivity>');
        expect(soap).toContain('<t:IsAllDayEvent>true</t:IsAllDayEvent>');
        expect(soap).toContain('<t:LegacyFreeBusyStatus>OOF</t:LegacyFreeBusyStatus>');
        expect(soap.indexOf('<t:Sensitivity>')).toBeLessThan(soap.indexOf('<t:Start>'));
        const before = { ...meeting, id: 'one', isPrivate: false, showAs: 'free' as const };
        const after = { ...meeting, id: 'one' };
        expect(changedFields(before, after)).toEqual(['showAs', 'isPrivate']);
        expect(updateMeetingSoap(before, after, changedFields(before, after))).toContain(
            'item:Sensitivity',
        );
    });
    it('keeps occupancy and series identity through the server parser and disk cache', () => {
        const parsed = mapCalendarItem({
            ItemId: { Id: 'one' },
            Subject: 'Vacation',
            Start: day.toISOString(),
            End: new Date(2026, 11, 15).toISOString(),
            IsAllDayEvent: true,
            LegacyFreeBusyStatus: 'OOF',
            Sensitivity: 'Private',
            IsRecurring: true,
            SeriesId: 'series',
        })!;
        expect(sanitizeEvents([parsed])[0]).toMatchObject({
            showAs: 'oof',
            isPrivate: true,
            isAllDay: true,
            seriesId: 'series',
        });
    });
    it('does not block a free event, but blocks an all-day absence in local availability', () => {
        const free = event({ showAs: 'free' });
        expect(freeWindows([free], day, work, at(8))).toEqual([
            { start: at(9).getTime(), end: at(18).getTime() },
        ]);
        const absent = event({
            isAllDay: true,
            showAs: 'oof',
            start: day.toISOString(),
            end: new Date(2026, 11, 15).toISOString(),
        });
        expect(freeWindows([absent], day, work, at(8))).toEqual([]);
        expect(
            availabilityFromEvents([absent], at(9).getTime(), at(10).getTime(), day, 'me').digits,
        ).toMatch(/^3+$/);
    });
});

describe('preparation and calendar gestures', () => {
    it('links only actual earlier occurrences of the same series and account', () => {
        const current = event({ isRecurring: true, seriesId: 'series', accountId: 'A' });
        const previous = event({
            id: 'previous',
            start: at(8).toISOString(),
            isRecurring: true,
            seriesId: 'series',
            accountId: 'A',
        });
        expect(
            previousOccurrence(current, [
                current,
                previous,
                { ...previous, id: 'foreign', accountId: 'B' },
            ]),
        ).toBe(previous);
        expect(previousOccurrence({ ...current, seriesId: undefined }, [previous])).toBeUndefined();
        expect(previousOccurrence(current, [{ ...previous, seriesId: 'another' }])).toBeUndefined();
    });
    it('snaps a move to 15 minutes while preserving duration, refuses other people and all-day events', () => {
        expect(droppedTime(event(), new Date(2026, 11, 15), 611)).toEqual({
            start: new Date(2026, 11, 15, 10, 15).getTime(),
            end: new Date(2026, 11, 15, 11, 15).getTime(),
        });
        expect(droppedTime(event({ isOrganizer: false }), day, 600)).toBeUndefined();
        expect(droppedTime(event({ isAllDay: true }), day, 600)).toBeUndefined();
        expect(droppedTime(event(), day, Number.NaN)).toBeUndefined();
        expect(droppedTime(event(), day, 1440)).toBeUndefined();
    });
    it('does not turn a nonexistent DST wall-clock position into a different time', () => {
        vi.stubEnv('TZ', 'Europe/Berlin');
        expect(droppedTime(event(), new Date(2026, 2, 29), 150)).toBeUndefined();
    });
});

describe('weekly focus suggestions', () => {
    it('spreads four blocks across distinct workdays inside working hours', () => {
        const slots = weeklyFocusSlots(snapshot(), day, at(8), 90, 4);
        expect(slots).toHaveLength(4);
        expect(new Set(slots.map((slot) => new Date(slot.start).toDateString())).size).toBe(4);
        expect(
            slots.every(
                (slot) =>
                    new Date(slot.start).getHours() >= 9 && new Date(slot.end).getHours() <= 18,
            ),
        ).toBe(true);
    });
    it('accounts for absence and hidden-account events without mutating the calendar', () => {
        const absent = event({
            isAllDay: true,
            showAs: 'oof',
            start: day.toISOString(),
            end: new Date(2026, 11, 15).toISOString(),
            accountId: 'hidden',
        });
        const snap = snapshot([absent]);
        const slots = weeklyFocusSlots(snap, day, at(8), 90, 4);
        expect(slots).toHaveLength(4);
        expect(slots.every((slot) => new Date(slot.start).getDay() !== 1)).toBe(true);
        expect(snap.events).toEqual([absent]);
    });
    it('does not propose unknown or stale account availability', () => {
        const snap = snapshot();
        snap.accounts = [{ id: 'hidden', label: '', color: '', visible: false, phase: 'error' }];
        expect(weeklyFocusSlots(snap, day, at(8), 90, 4)).toEqual([]);
        expect(weeklyFocusSlots(snapshot(), day, at(11), 90, 4)).toEqual([]);
    });
});
