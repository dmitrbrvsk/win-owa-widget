import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { MeetingExtrasStore } from '../src/main/meetingExtrasStore';
import { occurrenceSoap, verifiedOccurrence } from '../src/main/owa/occurrence';
import { dueReminders, ReminderScheduler } from '../src/main/reminders';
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
import { type CalendarEvent, type Snapshot } from '../src/shared/types';

import { ipcHarness } from './ipcSecurityHarness';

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
    store.update('a', '1', data);
    store.setPreferences('a', { ...DEFAULT_PREFERENCES, profile: 'quiet' });
    expect(new MeetingExtrasStore(false).get('a', '1')).toEqual(data);
    expect(new MeetingExtrasStore(false).preferences('a').profile).toBe('quiet');
    expect(store.get('b', '1')).toEqual(EMPTY_MEETING);
    const [file] = readdirSync(storage.dir);
    const path = nodePath.join(storage.dir, file);
    expect(readFileSync(path, 'utf8')).not.toContain('Private task');
    writeFileSync(path, 'corrupt');
    expect(() => new MeetingExtrasStore(false).update('a', '1', data)).toThrow();
    expect(readFileSync(path, 'utf8')).toBe('corrupt');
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
        missed,
        (e) => e.id === 'recorded',
    );
    scheduler.tick(now);
    scheduler.tick(now);
    expect(missed).toHaveBeenCalledOnce();
    expect(missed.mock.calls[0][0].map((e: CalendarEvent) => e.id)).toEqual(['missed']);
    expect(show).toHaveBeenCalledOnce();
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
it('verifies only a matching occurrence or exception and refuses the series master', () => {
    expect(occurrenceSoap('a&b')).toContain('Id="a&amp;b"');
    expect(verifiedOccurrence(answer('Occurrence'), 'instance')).toBe('fresh');
    expect(verifiedOccurrence(answer('Exception'), 'instance')).toBe('fresh');
    expect(() => verifiedOccurrence(answer('RecurringMaster'), 'instance')).toThrow();
    expect(() => verifiedOccurrence(answer('Occurrence', 'other'), 'instance')).toThrow();
    expect(() => verifiedOccurrence(answer('Occurrence').slice(0, -20), 'instance')).toThrow();
});
it('IPC isolates local metadata and history from other accounts and private mode', async () => {
    const h = ipcHarness(true);
    await h.service.syncNow();
    const snapshot = await h.call<Snapshot>('getSnapshot');
    const { account } = snapshot.participantGroups;
    const { id } = snapshot.events[0];
    await h.call('saveMeetingExtras', account, id, data);
    expect(await h.call('getMeetingExtras', account, id)).toEqual(data);
    expect((await h.call<Snapshot>('getSnapshot')).events.find((e) => e.id === id)?.favorite).toBe(
        true,
    );
    await expect(h.call('getMeetingExtras', 'wrong', id)).rejects.toThrow();
    await expect(h.call('saveMeetingExtras', account, 'unknown', data)).rejects.toThrow();
    await h.call('setPrivacyMode', true);
    await expect(h.call('getMeetingExtras', account, id)).rejects.toThrow();
    await expect(h.call('getExtraHistory', account)).rejects.toThrow();
    expect(
        (await h.call<Snapshot>('getSnapshot')).events.find((e) => e.id === id),
    ).not.toHaveProperty('favorite');
});
