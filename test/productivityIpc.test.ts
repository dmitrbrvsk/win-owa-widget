import { expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import {
    DEFAULT_PREFERENCES,
    duplicateDraft,
    EMPTY_MEETING,
    type MeetingExtras,
} from '../src/shared/meetingExtras';
import { type Snapshot } from '../src/shared/types';

import { ipcHarness } from './ipcSecurityHarness';

async function loadedDemo() {
    const h = ipcHarness(true);
    await h.service.syncNow();
    const snapshot = await h.call<Snapshot>('getSnapshot');
    return { ...h, account: snapshot.participantGroups.account, id: snapshot.events[0].id };
}

it('opens a duplicate with a bounded description and protects the draft in privacy mode', async () => {
    const h = ipcHarness(true);
    const prefix = 'a'.repeat(19_999);
    const draft = duplicateDraft(
        { ...demoEvents()[2], isAllDay: false },
        { attendees: [], bodyText: `${prefix}🗓️ tail` },
        new Date(),
    );
    await h.call('openCreateMeeting', draft);
    await expect(h.call('getCreatePrefill')).resolves.toBeNull();
    const [window] = h.windows;
    expect(await h.callFrom(window, 'getCreatePrefill')).toMatchObject({
        body: prefix,
        bodyTruncated: true,
    });
    await h.call('setPrivacyMode', true);
    await expect(h.callFrom(window, 'getCreatePrefill')).resolves.toBeNull();
    await h.call('setPrivacyMode', false);
    await expect(h.callFrom(window, 'getCreatePrefill')).resolves.toBeNull();
});

it('merges independent changes from two cards and rejects conflicts on the same field', async () => {
    const h = await loadedDemo();
    const { account, id } = h;
    const first = await h.call<MeetingExtras>('getMeetingExtras', account, id);
    const second = await h.call<MeetingExtras>('getMeetingExtras', account, id);
    const tasks = [{ id: '1', text: 'Saved first', done: false }];
    await h.call('saveMeetingExtras', account, id, { ...first, tasks }, first);
    expect(
        await h.call('saveMeetingExtras', account, id, { ...second, important: true }, second),
    ).toMatchObject({ important: true, tasks });
    await expect(
        h.call(
            'saveMeetingExtras',
            account,
            id,
            {
                ...second,
                tasks: [{ id: '2', text: 'Conflicting edit', done: false }],
            },
            second,
        ),
    ).rejects.toThrow(/Откройте карточку заново/);
    expect(await h.call('getMeetingExtras', account, id)).toMatchObject({ important: true, tasks });
});

it('saves a preference patch without reopening a mini widget that was closed', async () => {
    const h = await loadedDemo();
    const { account } = h;
    await h.call('saveExtraPreferences', account, { mini: true });
    const [mini] = h.windows;
    expect(mini.route).toContain('/mini');
    mini.close();
    await h.call('saveExtraPreferences', account, { profile: 'quiet' });
    await h.call('hideMini');
    expect(h.windows).toHaveLength(1);
    expect((await h.call<Snapshot>('getSnapshot')).extraPreferences).toEqual({
        ...DEFAULT_PREFERENCES,
        profile: 'quiet',
        mini: false,
    });
});

it('isolates local metadata and history from other accounts and private mode', async () => {
    const h = await loadedDemo();
    const { account, id } = h;
    const data = { ...EMPTY_MEETING, favorite: true };
    await h.call('saveMeetingExtras', account, id, data, EMPTY_MEETING);
    expect(await h.call('getMeetingExtras', account, id)).toEqual(data);
    expect((await h.call<Snapshot>('getSnapshot')).events.find((e) => e.id === id)?.favorite).toBe(
        true,
    );
    await expect(h.call('getMeetingExtras', 'wrong', id)).rejects.toThrow();
    await expect(
        h.call('saveMeetingExtras', account, 'unknown', data, EMPTY_MEETING),
    ).rejects.toThrow();
    await h.call('setPrivacyMode', true);
    await expect(h.call('getMeetingExtras', account, id)).rejects.toThrow();
    await expect(h.call('getExtraHistory', account)).rejects.toThrow();
    expect(
        (await h.call<Snapshot>('getSnapshot')).events.find((e) => e.id === id),
    ).not.toHaveProperty('favorite');
});

it('attendee lookup caches each version and cannot exhaust the quota for details or RSVP', async () => {
    const h = ipcHarness(false);
    const meeting = { ...demoEvents()[2], isOrganizer: false, changeKey: 'first' };
    h.service.events = [meeting];
    const attendees = [{ name: 'Alex', kind: 'required', response: 'accepted' }];
    const fetchDetails = vi.fn(async () => ({ attendees, bodyText: 'Private body' }));
    const respond = vi.fn(async () => {});
    Object.assign(h.service, { client: { fetchDetails, respond } });

    expect(await h.call('getAttendeesForSearch', meeting.id)).toEqual(attendees);
    await h.call('getAttendeesForSearch', meeting.id);
    expect(fetchDetails).toHaveBeenCalledOnce();
    for (let i = 1; i < 120; i += 1) {
        h.service.events = [{ ...meeting, changeKey: `key-${i}` }];
        // eslint-disable-next-line no-await-in-loop -- Exercise the sequential attendee-search budget.
        await h.call('getAttendeesForSearch', meeting.id);
    }
    expect(fetchDetails).toHaveBeenCalledTimes(120);
    h.service.events = [{ ...meeting, changeKey: 'overflow' }];
    await expect(h.call('getAttendeesForSearch', meeting.id)).rejects.toThrow(/Слишком много/);
    expect(await h.call('getDetails', meeting.id)).toHaveProperty('bodyText', 'Private body');
    await h.call('respond', meeting.id, 'accept');
    expect(respond).toHaveBeenCalledOnce();
    await h.call('setPrivacyMode', true);
    await expect(h.call('getAttendeesForSearch', meeting.id)).resolves.toEqual([]);
});
