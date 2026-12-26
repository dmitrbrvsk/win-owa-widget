import { expect, it } from 'vitest';

import { EMPTY_MEETING } from '../src/shared/meeting-extras';
import { IPC } from '../src/shared/types';

import { bootWidget } from './widgetRuntime';

const block = { start: '2027-01-14T06:00:00Z', end: '2027-01-14T06:30:00Z' };

it.each(['en', 'ru'])('reserves private focus time only after confirmation (%s)', async (lang) => {
    // Arrange
    const h = await bootWidget(true, lang);
    const plan = { slots: [block] };
    h.prompt.mockResolvedValueOnce({ response: 1 });

    // Act
    const result = await h.call('popup', 'reserveFocusPlan', plan);
    const created = (await h.snap()).events.find(
        (e) => e.title === 'Focus Time' && Date.parse(e.start) === Date.parse(block.start),
    );
    const retry = h.call('popup', 'reserveFocusPlan', plan);

    // Assert
    await expect(retry).rejects.toThrow('занято');
    expect(result).toMatchObject({ status: 'created', created: 1 });
    expect(created).toMatchObject({ isPrivate: true, showAs: 'busy' });
    expect(h.prompt).toHaveBeenCalledTimes(1);
});

it.each(['en', 'ru'])('rechecks the saved link before opening it (%s)', async (lang) => {
    // Arrange
    const h = await bootWidget(true, lang);
    const {
        events,
        participantGroups: { account },
    } = await h.snap();
    const { id } = events[0];
    const url = 'https://example.org/review';
    const extra = { ...EMPTY_MEETING, links: [{ title: 'Agenda', url }] };
    await h.call('popup', 'saveMeetingExtras', account, id, extra, EMPTY_MEETING);
    const pending = Promise.withResolvers<{ response: number }>();
    h.prompt.mockReturnValueOnce(pending.promise);

    // Act
    const result = h.call('popup', 'openPreparationLink', account, id, url);
    await h.call('popup', 'saveMeetingExtras', account, id, EMPTY_MEETING, extra);
    pending.resolve({ response: 1 });

    // Assert
    await expect(result).rejects.toThrow('не сохранена');
    expect(h.shell.openExternal).not.toHaveBeenCalled();
});

it('opens an approved preparation link without exposing unrelated URLs', async () => {
    // Arrange
    const h = await bootWidget();
    const {
        events,
        participantGroups: { account },
    } = await h.snap();
    const { id } = events[0];
    const url = 'https://example.org/review';
    const extra = { ...EMPTY_MEETING, links: [{ title: 'Agenda', url }] };
    await h.call('popup', 'saveMeetingExtras', account, id, extra, EMPTY_MEETING);
    h.prompt.mockResolvedValueOnce({ response: 1 });

    // Act
    await h.call('popup', 'openPreparationLink', account, id, url);
    const unrelated = h.call('popup', 'openPreparationLink', account, id, `${url}/other`);

    // Assert
    await expect(unrelated).rejects.toThrow('не сохранена');
    expect(h.shell.openExternal).toHaveBeenCalledExactlyOnceWith(url);
    expect(h.prompt).toHaveBeenCalledTimes(1);
});

it('uses the original meeting version and preserves the guest list on reschedule', async () => {
    // Arrange
    const h = await bootWidget();
    h.prompt.mockResolvedValue({ response: 1 });
    const draft = {
        ...block,
        title: 'Schedule test',
        location: 'Room',
        body: 'Agenda',
        requiredAttendees: ['guest@example.org'],
        optionalAttendees: [],
    };
    await h.call('popup', 'createMeeting', draft);
    const event = (await h.snap()).events.find((e) => e.title === draft.title)!;
    const input = {
        id: event.id,
        expectedChangeKey: event.changeKey,
        start: '2027-01-15T08:00:00.000Z',
        end: '2027-01-15T08:30:00.000Z',
    };

    // Act
    const result = await h.call('popup', 'rescheduleMeeting', input);
    const changed = (await h.snap()).events.find((e) => e.id === event.id);
    const invalid = h.call('popup', 'rescheduleMeeting', {
        ...input,
        expectedChangeKey: 'obsolete',
    });

    // Assert
    await expect(invalid).rejects.toThrow();
    expect(result).toEqual({ status: 'updated', invited: 1 });
    expect(changed).toMatchObject({
        title: draft.title,
        start: input.start,
        end: input.end,
        location: 'Room',
    });
    expect(h.prompt).toHaveBeenCalledTimes(2);
});

async function settings() {
    const h = await bootWidget(false);
    await h.call('welcome', 'finishWelcome', false);
    h.prompt.mockResolvedValue({ response: 1 });
    return h;
}

const work = { label: 'Work', serverUrl: 'work.example.org', username: '' };
const home = { label: 'Home', serverUrl: 'home.example.org', username: '' };

it('keeps the active editor account separate from the primary profile', async () => {
    // Arrange
    const h = await settings();
    const first = await h.call('settings', 'addAccount', work);
    const second = await h.call('settings', 'addAccount', home);
    await h.call('settings', 'setPrimaryAccount', first);
    await h.call('settings', 'openCreateMeeting');
    const before = await h.snap('create');

    // Act
    await h.call('create', 'selectAccount', second);
    await h.call('settings', 'renameAccount', second, 'Other', '#111111');
    await h.call('settings', 'setAccountVisible', second, false);
    const selected = await h.snap('create');
    await h.call('settings', 'showAllAccounts');
    const visible = await h.snap('settings');

    // Assert
    expect(before.selectedAccountId).toBe(first);
    expect(selected).toMatchObject({ selectedAccountId: second, primaryAccountId: first });
    expect(selected.accounts?.find((a) => a.id === second)).toMatchObject({
        visible: false,
        label: 'Other',
    });
    expect(visible.accounts?.every((a) => a.visible)).toBe(true);
    expect(h.win('create').webContents.send).toHaveBeenCalledWith(
        IPC.snapshot,
        expect.objectContaining({ selectedAccountId: second }),
    );
    expect(h.net.request).not.toHaveBeenCalled();
});

it('closes the removed profile’s editor only when removal is approved', async () => {
    // Arrange
    const h = await settings();
    const id = await h.call('settings', 'addAccount', work);
    await h.call('settings', 'setPrimaryAccount', id);
    await h.call('settings', 'openCreateMeeting');
    const editor = h.win('create');
    h.prompt.mockResolvedValueOnce({ response: 0 });

    // Act
    await h.call('settings', 'removeAccount', id);
    const kept = (await h.snap('settings')).accounts?.some((entry) => entry.id === id);
    const openAfterCancel = !editor.destroyed;
    await h.call('settings', 'removeAccount', id);
    const remaining = (await h.snap('settings')).accounts;

    // Assert
    expect(kept).toBe(true);
    expect(openAfterCancel).toBe(true);
    expect(editor.destroyed).toBe(true);
    expect(remaining?.some((entry) => entry.id === id)).toBe(false);
});

it('prevents stale or unauthorized writes before opening confirmation dialogs', async () => {
    // Arrange
    const h = await settings();
    await h.call('settings', 'addAccount', work);
    await h.call('settings', 'openStats');
    h.prompt.mockClear();

    // Act
    const results = await Promise.allSettled([
        h.call('stats', 'addAccount', home),
        h.call('stats', 'saveSettings', {}),
        h.call('settings', 'getStatsEvents', block, 'missing'),
        h.call('settings', 'getAvailability', { ...block, emails: [] }, 'missing'),
        h.call('settings', 'selectAccount', 'missing'),
    ]);

    // Assert
    expect(results.map((r) => r.status)).toEqual(Array.from({ length: 5 }, () => 'rejected'));
    expect(h.prompt).not.toHaveBeenCalled();
});
