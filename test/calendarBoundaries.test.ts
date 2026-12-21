import { expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import {
    argumentRecord,
    checkKeys,
    optionalBoolean,
    optionalInt,
    optionalString,
    parseBound,
    periodRange,
    stringList,
} from '../src/shared/mcpArgs';
import {
    decorateMeeting,
    DEFAULT_PREFERENCES,
    duplicateDraft,
    EMPTY_MEETING,
    filterMeetings,
    mergeExtraPreferences,
    mergeMeetingExtras,
    parseHistory,
    parseMeetingExtras,
    reminderLead,
} from '../src/shared/meetingExtras';
import { allDayRange } from '../src/shared/meetingOptions';

it('reads plain data only and refuses unexpected properties without invoking getters', () => {
    for (const input of [[], null, new Date(), 42])
        expect(() => argumentRecord(input)).toThrow('Invalid MCP arguments');
    const data: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    expect(argumentRecord(data)).toBe(data);
    const get = vi.fn();
    Object.defineProperty(data, 'name', { get });
    expect(() => checkKeys(data, ['name'])).toThrow('Unexpected');
    expect(get).not.toHaveBeenCalled();
    expect(() => checkKeys({ [Symbol('extra')]: 1 }, [])).toThrow('Unexpected');
});

it('distinguishes omitted arguments from valid false, zero or empty values', () => {
    for (const input of [{}, { key: null }, { key: undefined }]) {
        expect(optionalInt(input, 'key', 0, 1)).toBeUndefined();
        expect(optionalBoolean(input, 'key')).toBeUndefined();
        expect(optionalString(input, 'key')).toBeUndefined();
        expect(stringList(input, 'key', 2)).toEqual([]);
    }
    expect(optionalInt({ key: 0 }, 'key', 0, 1)).toBe(0);
    expect(optionalBoolean({ key: false }, 'key')).toBe(false);
    expect(optionalString({ key: '' }, 'key')).toBe('');
    expect(() => optionalString({ key: 'long' }, 'key', 3)).toThrow('Invalid argument');
    expect(() => optionalBoolean({ key: 'false' }, 'key')).toThrow('Invalid argument');
    for (const key of [1.5, -1, 2, '1'])
        expect(() => optionalInt({ key }, 'key', 0, 1)).toThrow('between');
    for (const key of ['a', ['a', 'b'], [0], [' '], ['a'.repeat(257)]])
        expect(() => stringList({ key }, 'key', 1)).toThrow();
});

it('treats a single date as a complete local day, including leap day', () => {
    const from = new Date(2028, 1, 29).getTime();
    const to = new Date(2028, 2, 1).getTime();
    for (const edge of ['from', 'to']) {
        expect(periodRange({ [edge]: '2028-02-29' }, {})).toMatchObject({ from, to });
    }
    expect(periodRange({}, {})).toMatchObject({ from: 0, to: 86_400_000 });
    for (const v of [42, 'a'.repeat(41), '2027-02-29', '2028-00-01', '2028-13-01', 'invalid']) {
        expect(() => parseBound(v, 'from')).toThrow('Invalid from');
    }
    expect(() => periodRange({ from: '2028-02-29', to: '2028-02-28' }, {})).toThrow('at most');
    expect(allDayRange('2028-2-29', '2028-02-29')).toBeNull();
});

const link = { title: '  Agenda ', url: 'https://example.org/agenda' };
const task = { id: 'a', text: 'Prepare', done: false };

it.each([
    null,
    [],
    { favorite: 1 },
    { category: 'a'.repeat(41) },
    { tasks: [{ ...task, text: ' ' }] },
    { tasks: Array.from({ length: 31 }, () => task) },
    { links: 'url' },
    { links: [link, link] },
    { links: Array.from({ length: 11 }, () => link) },
    { links: [{ ...link, url: 'http://example.org' }] },
])('rejects invalid local meeting data %#', (patch) => {
    const value = patch === null || Array.isArray(patch) ? patch : { ...EMPTY_MEETING, ...patch };
    expect(() => parseMeetingExtras(value)).toThrow();
});

it('merges link updates independently and rejects competing edits to the same field', () => {
    const local = { ...EMPTY_MEETING, links: [link] };
    const merged = mergeMeetingExtras({ ...EMPTY_MEETING, favorite: true }, EMPTY_MEETING, local);
    expect(merged).toMatchObject({ favorite: true, links: [{ title: 'Agenda', url: link.url }] });
    expect(mergeMeetingExtras(merged, EMPTY_MEETING, local)).toEqual(merged);
    expect(() => mergeMeetingExtras(merged, EMPTY_MEETING, { ...local, links: [] })).toThrow(
        'изменились',
    );
});

it('checks focus choices, normalizes domains and preserves unrelated preferences', () => {
    const patch = {
        focusMinutes: 90,
        focusCount: 2,
        checks: { disabled: ['place'], domains: 'EXAMPLE.ORG' },
    };
    expect(mergeExtraPreferences(DEFAULT_PREFERENCES, patch)).toMatchObject({
        ...DEFAULT_PREFERENCES,
        ...patch,
        checks: { disabled: ['place'], domains: 'example.org' },
    });
    for (const focusMinutes of ['90', 20])
        expect(() => mergeExtraPreferences(DEFAULT_PREFERENCES, { focusMinutes })).toThrow('focus');
});

it('requires explicit delivery confirmation for shown reminders only', () => {
    const record = {
        key: 'one',
        title: 'Review',
        at: '2027-01-11T08:30:00Z',
        kind: 'reminder',
        status: 'shown',
        displayConfirmed: true,
    };
    expect(parseHistory(record)).toEqual(record);
    expect(parseHistory({ ...record, status: 'missed' })).not.toHaveProperty('displayConfirmed');
    expect(() => parseHistory({ ...record, at: 'unknown' })).toThrow('Invalid date');
});

it('keeps unscheduled drafts free of invented content and respects the fallback reminder', () => {
    const event = {
        ...demoEvents()[0],
        isAllDay: false,
        start: '2027-01-11T10:00:00Z',
        end: '2027-01-11T11:00:00Z',
    };
    expect(decorateMeeting(event, undefined)).toBe(event);
    expect(decorateMeeting(event, EMPTY_MEETING).localColor).toBeUndefined();
    expect(reminderLead(event, DEFAULT_PREFERENCES, 13)).toBe(13);
    const now = new Date(event.start);
    expect(duplicateDraft(event, { attendees: [] }, now)).toMatchObject({
        attendees: [],
        optional: [],
        body: undefined,
    });
    expect(() => duplicateDraft({ ...event, end: event.start }, { attendees: [] }, now)).toThrow(
        'duration',
    );
    expect(
        filterMeetings([event], { from: '', to: '', attendee: '', category: '', organizer: '' }),
    ).toEqual([event]);
});
