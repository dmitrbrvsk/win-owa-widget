import { expect, it, vi } from 'vitest';

import { EMPTY_MEETING } from '../src/shared/meeting-extras';
import { type MeetingTemplate } from '../src/shared/meeting-templates';
import { type AvailabilityResult, type ParticipantGroup } from '../src/shared/types';

import { bootWidget } from './widgetRuntime';

const period = { start: '2027-01-12T10:00:00.000Z', end: '2027-01-12T11:00:00.000Z' };
const draft = {
    ...period,
    title: 'Budget review',
    location: 'Room 7',
    body: 'Agenda',
    requiredAttendees: ['guest@example.org'],
    optionalAttendees: [],
    recurrence: { kind: 'none' },
};

it('checks account scope on meeting tasks, history, templates and groups', async () => {
    // Arrange
    const h = await bootWidget();
    const {
        events,
        participantGroups: { account },
    } = await h.snap();
    const { id } = events[0];
    const tasks = [{ id: 'one', text: 'Send deck', done: false }];

    // Act
    const base = await h.call('popup', 'getMeetingExtras', account, id);
    await h.call(
        'popup',
        'saveMeetingExtras',
        account,
        id,
        { ...EMPTY_MEETING, tasks, favorite: true },
        base,
    );
    await h.call('popup', 'setNote', id, 'Agenda');
    const preparation = await h.call('popup', 'getPreparation', account, id);
    const favorite = (await h.snap()).events.find((e) => e.id === id)?.favorite;
    const stale = await h
        .call('popup', 'getMeetingExtras', account, 'missing')
        .catch((error: unknown) => error);
    const wrong = await h
        .call('popup', 'getExtraHistory', 'other')
        .catch((error: unknown) => error);
    const history = await h.call('popup', 'getExtraHistory', account);
    const input = {
        name: 'Weekly',
        duration: 60,
        title: 'Review',
        location: 'HQ',
        requiredAttendees: [],
        optionalAttendees: [],
        body: 'Agenda',
    };
    const [template] = (await h.call(
        'popup',
        'saveMeetingTemplate',
        account,
        input,
    )) as MeetingTemplate[];
    const templates = await h.call('popup', 'getMeetingTemplates', account);
    const deleted = await h.call('popup', 'deleteMeetingTemplate', account, template.id);
    const group = (await h.call('popup', 'saveParticipantGroup', account, {
        name: 'Team',
        emails: ['a@example.org'],
    })) as ParticipantGroup;
    const { groups } = (await h.snap()).participantGroups;
    await h.call('popup', 'deleteParticipantGroup', account, group.id);

    // Assert
    expect(base).toEqual(EMPTY_MEETING);
    expect(preparation).toMatchObject({
        note: 'Agenda',
        extras: { tasks, favorite: true },
    });
    expect(favorite).toBe(true);
    expect(stale).toBeInstanceOf(Error);
    expect(String(stale)).toContain('not loaded');
    expect(wrong).toBeInstanceOf(Error);
    expect(String(wrong)).toContain('Account');
    expect(history).toEqual(expect.any(Array));
    expect(templates).toEqual([template]);
    expect(deleted).toEqual([]);
    expect(groups).toEqual([group]);
    expect((await h.snap()).participantGroups.groups).toEqual([]);
});

it('tracks the mini window preference on explicit hide and native close', async () => {
    // Arrange
    const h = await bootWidget();
    const {
        participantGroups: { account },
    } = await h.snap();

    // Act
    await h.call('popup', 'saveExtraPreferences', account, { mini: true, profile: 'quiet' });
    const mini = h.win('mini');
    mini.emit('ready-to-show');
    const { visible } = mini;
    await h.call('mini', 'hideMini');
    const closed = mini.destroyed;
    await h.call('popup', 'saveExtraPreferences', account, { mini: true });
    h.win('mini').close();

    // Assert
    expect(visible).toBe(true);
    expect(closed).toBe(true);
    expect((await h.snap()).extraPreferences?.mini).toBe(false);
});

it('keeps conference settings scoped to the editor and never exposes a saved API key', async () => {
    // Arrange
    const h = await bootWidget();
    const get = { kind: 'get' };
    const use = { kind: 'use' };
    const save = { kind: 'save', config: { mode: 'link', url: 'https://example.org/room' } };

    // Act
    const blocked = await h.call('popup', 'conference', get).catch((error: unknown) => error);
    await h.call('popup', 'openCreateMeeting');
    const command = (action: unknown) => h.call('create', 'conference', action);
    const cancelled = await command(save);
    const empty = await command(get);
    h.prompt.mockResolvedValue({ response: 1 });
    await command(save);
    const link = await command(use);
    const config = { mode: 'ktalk', space: 'demo.ktalk.ru', token: 'talkusr.test-fixture' };
    await command({ kind: 'save', config });
    const saved = await command(get);
    const room = await command(use);
    await command({ kind: 'forget' });

    // Assert
    expect(blocked).toBeInstanceOf(Error);
    expect(String(blocked)).toContain('editor');
    expect(cancelled).toBeNull();
    expect(empty).toBeNull();
    expect(link).toMatchObject({ url: save.config.url });
    expect(saved).toEqual({ mode: 'ktalk', target: config.space });
    expect(room).toMatchObject({ url: 'https://demo.ktalk.ru/example' });
    expect(await command(get)).toBeNull();
    expect(h.net.request).not.toHaveBeenCalled();
});

it('keeps meeting context menus open across blur and copies only a calendar entry', async () => {
    // Arrange
    const h = await bootWidget();
    const popup = h.win('popup');
    popup.emit('ready-to-show');
    const event = (await h.snap()).events.find((e) => e.joinUrl && !e.isCancelled)!;
    h.menu.buildFromTemplate.mockClear();

    // Act
    await h.call('popup', 'meetingMenu', 'gone');
    const initialMenus = h.menu.buildFromTemplate.mock.calls.length;
    await h.call('popup', 'meetingMenu', event.id);
    await h.call('popup', 'meetingMenu', event.id);
    const menuCount = h.menu.buildFromTemplate.mock.calls.length;
    const menu = h.menu.buildFromTemplate.mock.results[0].value as ReturnType<
        typeof h.menu.buildFromTemplate
    >;
    popup.emit('blur');
    const { visible } = popup;
    menu.items[0].click?.();
    const [options] = menu.popup.mock.calls[0];
    options.callback();
    await vi.advanceTimersByTimeAsync(201);
    const visibleAfterBlur = popup.visible;
    await h.call('popup', 'openUrl', 'https://unrelated.example.org/other');
    const opened = h.shell.openExternal.mock.calls.length;
    await h.call('popup', 'openUrl', event.joinUrl);

    // Assert
    expect(initialMenus).toBe(0);
    expect(menuCount).toBe(1);
    expect(visible).toBe(true);
    expect(h.clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(visibleAfterBlur).toBe(false);
    expect(opened).toBe(0);
    expect(h.shell.openExternal).toHaveBeenCalledWith(event.joinUrl);
});

it('uses the selected range for availability, statistics and directory lookups', async () => {
    // Arrange
    const h = await bootWidget();

    // Act
    const blocked = await h
        .call('popup', 'watchSlots', { kind: 'list' })
        .catch((error: unknown) => error);
    await h.call('popup', 'openAvailability');
    const watches = await h.call('availability', 'watchSlots', { kind: 'list' });
    const range = { ...period, emails: draft.requiredAttendees };
    const result = (await h.call('availability', 'getAvailability', range)) as AvailabilityResult;
    const stats = await h.call('popup', 'getStatsEvents', period);
    const short = await h.call('popup', 'resolvePeople', 'a');
    const suggestions = await h.call('popup', 'resolvePeople', 'de');
    const frequent = await h.call('popup', 'getFrequent');
    await h.call('popup', 'forgetFrequent');
    const event = (await h.snap()).events[0];
    const details = await h.call('popup', 'getDetails', event.id);

    // Assert
    expect(blocked).toBeInstanceOf(Error);
    expect(String(blocked)).toContain('availability');
    expect(watches).toEqual([]);
    expect(result.people.map((row) => row.email)).toContain('guest@example.org');
    expect(stats).toEqual(expect.any(Array));
    expect(short).toEqual([]);
    expect(suggestions).toEqual(expect.any(Array));
    expect(frequent).toHaveProperty('people');
    expect(details).toMatchObject({
        attendees: await h.call('popup', 'getAttendeesForSearch', event.id),
    });
    expect(h.net.request).not.toHaveBeenCalled();
});
