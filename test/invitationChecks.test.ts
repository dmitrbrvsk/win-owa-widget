import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CHECKS, invitationChecks, parseRules } from '../src/shared/invitation-checks';
import { meetingChangeText } from '../src/shared/meeting-confirm';
import { DEFAULT_PREFERENCES } from '../src/shared/meeting-extras';
import {
    type AvailabilityRequest,
    type CreateMeetingInput,
    type Snapshot,
} from '../src/shared/types';

const snap = {
    settings: { account: { username: 'a@corp.ru' }, workdayStartHour: 9, workdayEndHour: 18 },
} as Snapshot;
const input: CreateMeetingInput = {
    start: new Date(2026, 11, 15, 20).toISOString(),
    end: new Date(2026, 11, 15, 21).toISOString(),
    requiredAttendees: ['a@other.ru', 'b@corp.ru'],
    optionalAttendees: [],
    title: 'Sync',
    body: '',
    location: '',
    recurrence: { kind: 'none' },
};
const load = async (r: AvailabilityRequest) => ({
    ...r,
    slotMinutes: 30,
    people: r.emails.map((email, i) => ({ email, digits: i ? '30' : '02' })),
});
beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 14, 12), toFake: ['Date'] });
});
afterEach(() => {
    vi.useRealTimers();
});
it('warns about a start that has passed even with every optional check off', async () => {
    // Arrange
    const checks = { domains: '', disabled: [...CHECKS] };
    const quiet = { ...snap, extraPreferences: { ...DEFAULT_PREFERENCES, checks } };
    const past = { ...input, start: new Date(2026, 11, 14, 10).toISOString() };
    const original = { start: past.start, end: past.end, emails: past.requiredAttendees };
    const justBegun = { ...input, start: new Date(2026, 11, 14, 11, 57).toISOString() };

    // Act
    const issues = await invitationChecks(past, quiet, load, true);
    const untouched = await invitationChecks(past, quiet, load, true, original);
    const recent = await invitationChecks(justBegun, quiet, load, true);

    // Assert
    expect(issues).toEqual(['Время начала встречи уже прошло']);
    expect(untouched).toEqual([]);
    expect(recent).toEqual([]);
});
it('checks all six warning cases without submitting an invitation', async () => {
    const issues = await invitationChecks(input, snap, load, false);
    expect(issues).toHaveLength(6);
    expect(issues).toContain('External addresses · a@other.ru');
    expect(issues).toContain('Required attendees busy · a@other.ru');
    expect(issues).toContain('Out of office · b@corp.ru');
});
it('supports explicit domains and per-account opt-out, including no network calls', async () => {
    const read = vi.fn(load);
    const checks = parseRules({
        domains: 'corp.ru, other.ru',
        disabled: CHECKS.filter((c) => c !== 'domains'),
    });
    expect(
        await invitationChecks(
            input,
            { ...snap, extraPreferences: { ...DEFAULT_PREFERENCES, checks } },
            read,
            true,
        ),
    ).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(() => parseRules({ domains: '@bad', disabled: [] })).toThrow();
});
it('batches large groups and treats missing results as unknown', async () => {
    const read = vi.fn(async (r: AvailabilityRequest) => ({ ...r, slotMinutes: 30, people: [] }));
    const requiredAttendees = Array.from({ length: 22 }, (_, i) => `p${i}@corp.ru`);
    const issues = await invitationChecks({ ...input, requiredAttendees }, snap, read, false);
    expect(issues.join(' ')).toContain('Unknown availability');
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.calls[0][0].emails).toHaveLength(20);
});
it('does not report work hours for an all-day meeting on a work day', async () => {
    const free = async (r: AvailabilityRequest) => ({
        ...r,
        slotMinutes: 30,
        people: r.emails.map((email) => ({ email, digits: '0'.repeat(48) })),
    });
    const allDay: CreateMeetingInput = {
        ...input,
        isAllDay: true,
        start: new Date(2026, 11, 15, 0).toISOString(),
        end: new Date(2026, 11, 16, 0).toISOString(),
        body: 'Agenda',
        location: 'Room',
        requiredAttendees: ['b@corp.ru'],
    };
    expect(await invitationChecks(allDay, snap, free, false)).toEqual([]);
    const timed = { ...allDay, isAllDay: false, start: input.start, end: input.end };
    expect((await invitationChecks(timed, snap, free, false)).join(' ')).toContain(
        'Outside work hours',
    );
});

it.each(['requiredAttendees', 'optionalAttendees'] as const)(
    'warns in both dialogs for a new guest in %s without moving a past meeting',
    async (field) => {
        // Arrange
        const checks = { domains: '', disabled: [...CHECKS] };
        const quiet = { ...snap, extraPreferences: { ...DEFAULT_PREFERENCES, checks } };
        const past = {
            ...input,
            id: 'review',
            start: new Date(2026, 11, 14, 9).toISOString(),
            end: new Date(2026, 11, 14, 10).toISOString(),
        };
        const original = { ...past, emails: past.requiredAttendees };
        const edit = { ...past, [field]: [...past[field], 'new@corp.ru'] };
        const notice = 'The meeting start time has already passed';

        // Act
        const warnings = await invitationChecks(edit, quiet, load, false, original);
        const confirm = meetingChangeText(past, edit, [field], 'en');

        // Assert
        expect(warnings).toEqual([notice]);
        expect(confirm.detail).toContain(notice);
    },
);

it('does not warn for removals, role changes or case changes alone', async () => {
    // Arrange
    const past = { ...input, id: 'review', start: new Date(2026, 11, 14, 9).toISOString() };
    const original = { ...past, emails: past.requiredAttendees };
    const edit = { ...past, requiredAttendees: [], optionalAttendees: ['B@corp.ru'] };

    // Act
    const warnings = await invitationChecks(edit, snap, load, false, original);
    const confirm = meetingChangeText(past, edit, ['requiredAttendees', 'optionalAttendees'], 'en');

    // Assert
    expect(warnings).not.toContain('The meeting start time has already passed');
    expect(confirm.detail).not.toContain('The meeting start time has already passed');
});
