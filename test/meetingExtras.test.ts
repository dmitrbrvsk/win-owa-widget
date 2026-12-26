import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { MeetingExtrasStore } from '../src/main/meetingExtrasStore';
import { calendarItemSoap, verifiedCalendarItem } from '../src/main/owa/occurrence';
import { dueReminders, reminderKey, ReminderScheduler } from '../src/main/reminders';
import {
    decorateMeeting,
    DEFAULT_PREFERENCES,
    duplicateDraft,
    EMPTY_MEETING,
    filterMeetings,
    parseMeetingExtras,
    parsePreferences,
    profileAllows,
    reminderLead,
} from '../src/shared/meetingExtras';
import { privateEvent } from '../src/shared/privacy';
import { type CalendarEvent } from '../src/shared/types';

const storage = vi.hoisted(() => ({ dir: '', available: true }));
vi.mock('electron', () => ({
    app: { getPath: () => storage.dir, isPackaged: true },
    safeStorage: {
        isEncryptionAvailable: () => storage.available,
        encryptString: (s: string) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`),
        decryptString: (b: Buffer) => {
            const s = b.toString();
            if (!s.startsWith('enc:')) throw new Error('Invalid encrypted data');
            return Buffer.from(s.slice(4), 'base64').toString();
        },
    },
}));
beforeEach(() => {
    storage.dir = mkdtempSync(nodePath.join(tmpdir(), 'owa-extras-test-'));
    storage.available = true;
});
afterEach(() => rmSync(storage.dir, { recursive: true, force: true }));

const now = new Date(2026, 11, 3, 10, 0);
const event = (id: string, minutes = 10, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
    id,
    title: 'Командная встреча',
    start: new Date(now.getTime() + minutes * 60_000).toISOString(),
    end: new Date(now.getTime() + (minutes + 30) * 60_000).toISOString(),
    isAllDay: false,
    platform: 'teams',
    isCancelled: false,
    isOrganizer: true,
    responseType: 'organizer',
    categories: ['Engineering'],
    organizer: 'Алена',
    organizerEmail: 'lead@example.com',
    isRecurring: false,
    ...extra,
});
const data = {
    ...EMPTY_MEETING,
    favorite: true,
    important: true,
    category: 'Team',
    color: 'green' as const,
    tasks: [{ id: '1', text: 'Private task', done: false }],
};

it('persists encrypted account-bound categories, favorites and checklists, preserving unrestorable data', () => {
    const store = new MeetingExtrasStore(false);
    store.update('a', '1', data, EMPTY_MEETING);
    store.setPreferences('a', { ...DEFAULT_PREFERENCES, profile: 'quiet' });
    expect(new MeetingExtrasStore(false).get('a', '1')).toEqual(data);
    expect(new MeetingExtrasStore(false).preferences('a').profile).toBe('quiet');
    expect(store.get('b', '1')).toEqual(EMPTY_MEETING);
    const [file] = readdirSync(storage.dir);
    const path = nodePath.join(storage.dir, file);
    expect(readFileSync(path, 'utf8')).not.toContain('Private task');
    writeFileSync(path, 'corrupt');
    const recovered = new MeetingExtrasStore(false);
    expect(recovered.get('a', '1')).toEqual(data);
    expect(recovered.storageStatus('a').recovery).toBe('restored');
    expect(readFileSync(path, 'utf8')).toBe('corrupt');
    recovered.setPreferences('a', { mini: true });
    const quarantined = readdirSync(storage.dir).find((name) =>
        name.startsWith(`${file}.corrupt-`),
    );
    expect(quarantined).toBeDefined();
    expect(readFileSync(nodePath.join(storage.dir, quarantined!), 'utf8')).toBe('corrupt');
    expect(new MeetingExtrasStore(false).preferences('a').mini).toBe(true);
});

it('preserves damaged metadata when it has no readable backup', () => {
    new MeetingExtrasStore(false).update('a', '1', data, EMPTY_MEETING);
    const [file] = readdirSync(storage.dir);
    const path = nodePath.join(storage.dir, file);
    writeFileSync(path, 'corrupt');

    const reopened = new MeetingExtrasStore(false);
    expect(reopened.storageStatus('a').recovery).toBe('unavailable');
    expect(() => reopened.update('a', '2', data, EMPTY_MEETING)).toThrow();
    expect(readFileSync(path, 'utf8')).toBe('corrupt');
});

it('reclaims empty legacy rows without discarding user metadata', () => {
    const store = new MeetingExtrasStore(false);
    store.update('a', 'meaningful', data, EMPTY_MEETING);
    const [file] = readdirSync(storage.dir);
    const path = nodePath.join(storage.dir, file);
    const raw = {
        version: 1,
        preferences: DEFAULT_PREFERENCES,
        history: [],
        meetings: [
            ['meaningful', data],
            ...Array.from({ length: 999 }, (_, i) => [String(i), EMPTY_MEETING]),
        ],
    };
    writeFileSync(path, `enc:${Buffer.from(JSON.stringify(raw)).toString('base64')}`);

    const reopened = new MeetingExtrasStore(false);
    reopened.update('a', 'new', data, EMPTY_MEETING);
    expect(reopened.get('a', 'meaningful')).toEqual(data);
    expect(reopened.get('a', 'new')).toEqual(data);
    reopened.update('a', 'new', EMPTY_MEETING, data);
    const saved: unknown = JSON.parse(
        Buffer.from(readFileSync(path, 'utf8').slice(4), 'base64').toString(),
    );
    expect(saved).toMatchObject({ meetings: [['meaningful', data]] });
});

it('validates local writes and strips unknown fields', () => {
    expect(() => parseMeetingExtras({ ...data, color: 'url()' })).toThrow();
    expect(() => parseMeetingExtras({ ...data, tasks: [data.tasks[0], data.tasks[0]] })).toThrow();
    expect(() => parsePreferences({ ...DEFAULT_PREFERENCES, normal: 61 })).toThrow();
    expect(parseMeetingExtras({ ...data, secret: 'ignored' })).toEqual(data);
});
it('applies independent reminder rules, profiles and global disable', () => {
    const prefs = { ...DEFAULT_PREFERENCES, smart: true };
    const important = event('important', 14, { important: true, isRecurring: true });
    const ordinary = event('normal', 10);
    const recurring = event('recurring', 1, { isRecurring: true });
    expect(
        dueReminders(
            [important, ordinary, recurring],
            now,
            (e) => reminderLead(e, prefs, 5),
            new Set(),
        ).map((e) => e.id),
    ).toEqual(['recurring', 'important']);
    expect(reminderLead(important, prefs, -1)).toBe(-1);
    expect(profileAllows(ordinary, { ...prefs, profile: 'quiet' })).toBe(false);
    expect(profileAllows(important, { ...prefs, profile: 'quiet' })).toBe(true);
    expect(profileAllows(important, { ...prefs, profile: 'presentation' })).toBe(false);
});
it('records missed reminders only once and does not mark already recorded ones as missed', () => {
    const missed = vi.fn<(events: CalendarEvent[]) => void>();
    const show = vi.fn<(events: CalendarEvent[]) => void>();
    const scheduler = new ReminderScheduler(
        () => [event('missed', -6), event('recorded', -9), event('upcoming', 1)],
        () => 5,
        show,
        { missed, recorded: () => new Set([reminderKey(event('recorded', -9))]) },
    );
    scheduler.tick(now);
    scheduler.tick(now);
    expect(missed).toHaveBeenCalledOnce();
    expect(missed.mock.calls[0][0].map((e: CalendarEvent) => e.id)).toEqual(['missed']);
    expect(show).toHaveBeenCalledOnce();
});
it('records a missed reminder when delivery was attempted without a display confirmation', () => {
    const meeting = event('due', 1);
    const show = vi.fn();
    const missed = vi.fn();
    const scheduler = new ReminderScheduler(
        () => [meeting],
        () => 5,
        show,
        { missed },
    );
    scheduler.tick(now);
    scheduler.tick(now);
    expect(show).toHaveBeenCalledTimes(1);
    expect(missed).not.toHaveBeenCalled();

    scheduler.tick(new Date(now.getTime() + 6 * 60_000));
    expect(show).toHaveBeenCalledTimes(1);
    expect(missed).toHaveBeenCalledWith([meeting]);
});

it('deduplicates notification history and redacts private metadata from snapshots', () => {
    const store = new MeetingExtrasStore(true);
    const history = {
        key: 'k',
        title: 'Private event',
        at: now.toISOString(),
        kind: 'reminder' as const,
        status: 'missed' as const,
    };
    store.record('a', [history]);
    store.record('a', [history]);
    expect(store.history('a')).toEqual([history]);
    expect(store.history('b')).toEqual([]);
    expect(privateEvent(decorateMeeting(event('1'), data))).not.toHaveProperty('favorite');
    expect(privateEvent(decorateMeeting(event('1'), data))).not.toHaveProperty('localCategory');
});
it('duplicate creates a new draft, preserves duration, copies attendees and never copies edit identity', () => {
    const result = duplicateDraft(
        event('origin', -120),
        {
            attendees: [
                {
                    name: 'Required',
                    email: 'required@example.com',
                    kind: 'required',
                    response: 'accepted',
                },
                {
                    name: 'Optional',
                    email: 'optional@example.com',
                    kind: 'optional',
                    response: 'accepted',
                },
            ],
            bodyText: 'Agenda',
        },
        now,
    );
    expect(result.editId).toBeUndefined();
    expect(Date.parse(result.start!)).toBeGreaterThan(now.getTime());
    expect(Date.parse(result.end!) - Date.parse(result.start!)).toBe(30 * 60_000);
    expect(result.attendees).toEqual(['required@example.com']);
    expect(result.optional).toEqual(['optional@example.com']);
    expect(result.body).toBe('Agenda');
});
it('advanced filters combine category, organizer and local date range', () => {
    const chosen = decorateMeeting(event('a'), data);
    expect(
        filterMeetings([chosen, event('b', 10, { organizer: 'Иван' })], {
            organizer: 'Алёна',
            category: 'team',
            from: '2026-12-03',
            to: '2026-12-03',
            attendee: '',
        }),
    ).toEqual([chosen]);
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

it('keeps favorite notes encrypted, owner-bound and separate from settings snapshots', () => {
    const store = new MeetingExtrasStore(false);
    const email = 'lead@example.org';
    store.setPreferences('me', { colleagues: [{ email }] });
    store.saveColleagueNote('me', email, '', 'private text');
    expect(new MeetingExtrasStore(false).colleagueNote('me', email)).toBe('private text');
    expect(JSON.stringify(store.preferences('me'))).not.toContain('private text');
    expect(store.colleagueNote('other', email)).toBe('');
    expect(() => store.saveColleagueNote('me', email, '', 'stale')).toThrow();
    expect(() => store.saveColleagueNote('me', email, 'private text', 'x'.repeat(2001))).toThrow();
    store.setPreferences('me', { colleagues: [] });
    expect(store.colleagueNote('me', email)).toBe('');
    expect(() => store.saveColleagueNote('me', email, '', 'removed')).toThrow();
});
