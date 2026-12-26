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
} from '../src/shared/mcp-args';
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
} from '../src/shared/meeting-extras';
import { allDayRange } from '../src/shared/meeting-options';

it('reads plain data only and refuses unexpected properties without invoking getters', () => {
    // Arrange
    const invalid = [[], null, new Date(), 42];
    const data: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    const get = vi.fn();
    const accessor = Object.defineProperty({}, 'name', { get });

    // Act
    const parse = invalid.map((value) => () => argumentRecord(value));
    const plain = argumentRecord(data);
    const readGetter = () => checkKeys(accessor, ['name']);
    const readSymbol = () => checkKeys({ [Symbol('extra')]: 1 }, []);

    // Assert
    for (const attempt of parse) expect(attempt).toThrow('Invalid MCP arguments');
    expect(plain).toBe(data);
    expect(readGetter).toThrow('Unexpected');
    expect(get).not.toHaveBeenCalled();
    expect(readSymbol).toThrow('Unexpected');
});

it('distinguishes omitted arguments from valid false, zero or empty values', () => {
    // Arrange
    const omitted = [{}, { key: null }, { key: undefined }];
    const badIntegers = [1.5, -1, 2, '1'];
    const badLists = ['a', ['a', 'b'], [0], [' '], ['a'.repeat(257)]];

    // Act
    const defaults = omitted.map((input) => [
        optionalInt(input, 'key', 0, 1),
        optionalBoolean(input, 'key'),
        optionalString(input, 'key'),
        stringList(input, 'key', 2),
    ]);
    const zero = optionalInt({ key: 0 }, 'key', 0, 1);
    const off = optionalBoolean({ key: false }, 'key');
    const empty = optionalString({ key: '' }, 'key');
    const tooLong = () => optionalString({ key: 'long' }, 'key', 3);
    const wrongType = () => optionalBoolean({ key: 'false' }, 'key');
    const numbers = badIntegers.map((key) => () => optionalInt({ key }, 'key', 0, 1));
    const lists = badLists.map((key) => () => stringList({ key }, 'key', 1));

    // Assert
    for (const value of defaults) expect(value).toEqual([undefined, undefined, undefined, []]);
    expect(zero).toBe(0);
    expect(off).toBe(false);
    expect(empty).toBe('');
    expect(tooLong).toThrow('Invalid argument');
    expect(wrongType).toThrow('Invalid argument');
    for (const parse of numbers) expect(parse).toThrow('between');
    for (const parse of lists) expect(parse).toThrow();
});

it('treats a single date as a complete local day, including leap day', () => {
    // Arrange
    const from = new Date(2028, 1, 29).getTime();
    const to = new Date(2028, 2, 1).getTime();
    const invalid = [42, 'a'.repeat(41), '2027-02-29', '2028-00-01', '2028-13-01', 'invalid'];

    // Act
    const ranges = ['from', 'to'].map((edge) => periodRange({ [edge]: '2028-02-29' }, {}));
    const fallback = periodRange({}, {});
    const malformed = invalid.map((v) => () => parseBound(v, 'from'));
    const backwards = () => periodRange({ from: '2028-02-29', to: '2028-02-28' }, {});
    const unpadded = allDayRange('2028-2-29', '2028-02-29');

    // Assert
    for (const range of ranges) expect(range).toMatchObject({ from, to });
    expect(fallback).toMatchObject({ from: 0, to: 86_400_000 });
    for (const parse of malformed) expect(parse).toThrow('Invalid from');
    expect(backwards).toThrow('at most');
    expect(unpadded).toBeNull();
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
    // Arrange
    const value = patch === null || Array.isArray(patch) ? patch : { ...EMPTY_MEETING, ...patch };

    // Act
    const parse = () => parseMeetingExtras(value);

    // Assert
    expect(parse).toThrow();
});

it('merges link updates independently and rejects competing edits to the same field', () => {
    // Arrange
    const local = { ...EMPTY_MEETING, links: [link] };

    // Act
    const merged = mergeMeetingExtras({ ...EMPTY_MEETING, favorite: true }, EMPTY_MEETING, local);
    const again = mergeMeetingExtras(merged, EMPTY_MEETING, local);
    const competing = () => mergeMeetingExtras(merged, EMPTY_MEETING, { ...local, links: [] });

    // Assert
    expect(merged).toMatchObject({ favorite: true, links: [{ title: 'Agenda', url: link.url }] });
    expect(again).toEqual(merged);
    expect(competing).toThrow('изменились');
});

it('checks focus choices, normalizes domains and preserves unrelated preferences', () => {
    // Arrange
    const patch = {
        focusMinutes: 90,
        focusCount: 2,
        checks: { disabled: ['place'], domains: 'EXAMPLE.ORG' },
    };

    // Act
    const merged = mergeExtraPreferences(DEFAULT_PREFERENCES, patch);
    const invalid = ['90', 20].map(
        (focusMinutes) => () => mergeExtraPreferences(DEFAULT_PREFERENCES, { focusMinutes }),
    );

    // Assert
    expect(merged).toMatchObject({
        ...DEFAULT_PREFERENCES,
        ...patch,
        checks: { disabled: ['place'], domains: 'example.org' },
    });
    for (const parse of invalid) expect(parse).toThrow('focus');
});

it('requires explicit delivery confirmation for shown reminders only', () => {
    // Arrange
    const record = {
        key: 'one',
        title: 'Review',
        at: '2027-01-11T08:30:00Z',
        kind: 'reminder',
        status: 'shown',
        displayConfirmed: true,
    };

    // Act
    const shown = parseHistory(record);
    const missed = parseHistory({ ...record, status: 'missed' });
    const badDate = () => parseHistory({ ...record, at: 'unknown' });

    // Assert
    expect(shown).toEqual(record);
    expect(missed).not.toHaveProperty('displayConfirmed');
    expect(badDate).toThrow('Invalid date');
});

it('keeps unscheduled drafts free of invented content and respects the fallback reminder', () => {
    // Arrange
    const event = {
        ...demoEvents()[0],
        isAllDay: false,
        start: '2027-01-11T10:00:00Z',
        end: '2027-01-11T11:00:00Z',
    };
    const now = new Date(event.start);

    // Act
    const original = decorateMeeting(event, undefined);
    const decorated = decorateMeeting(event, EMPTY_MEETING);
    const lead = reminderLead(event, DEFAULT_PREFERENCES, 13);
    const draft = duplicateDraft(event, { attendees: [] }, now);
    const instant = () => duplicateDraft({ ...event, end: event.start }, { attendees: [] }, now);
    const visible = filterMeetings([event], {
        from: '',
        to: '',
        attendee: '',
        category: '',
        organizer: '',
    });

    // Assert
    expect(original).toBe(event);
    expect(decorated.localColor).toBeUndefined();
    expect(lead).toBe(13);

    expect(draft).toMatchObject({
        attendees: [],
        optional: [],
        body: undefined,
    });
    expect(instant).toThrow('duration');
    expect(visible).toEqual([event]);
});
