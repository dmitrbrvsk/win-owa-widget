import { expect, it } from 'vitest';

import { DEFAULT_PREFERENCES, mergeExtraPreferences } from '../src/shared/meetingExtras';

import { bootWidget } from './widgetRuntime';

const person = { email: 'alex@example.org', name: 'Alex', room: 'https://meet.example.org/alex' };
const save = (colleagues: unknown) => mergeExtraPreferences(DEFAULT_PREFERENCES, { colleagues });
it('keeps normalized favorites through unrelated preference updates', () => {
    const stored = save([
        { ...person, email: ' Alex@EXAMPLE.org ', name: ' Alex ' },
        { email: 'b@example.org' },
    ]);
    expect(mergeExtraPreferences(stored, { mini: true }).colleagues).toEqual([
        person,
        { email: 'b@example.org' },
    ]);
});
it('rejects invalid addresses, duplicates, excess people and unsafe rooms', () => {
    for (const people of [
        [{}],
        [{ email: 'x' }],
        [person, { ...person, email: 'Alex@example.org' }],
        Array.from({ length: 21 }, (_, n) => ({ email: `${n}@example.org` })),
        ...['file:///tmp/room', 'http://meet.example.org', '/path', 'https://user@other.org'].map(
            (room) => [{ ...person, room }],
        ),
    ]) {
        expect(() => save(people)).toThrow();
    }
});
it('binds favorites to the active account and hides them in privacy mode', async () => {
    const h = await bootWidget();
    const { account } = (await h.snap()).participantGroups;
    const patch = { colleagues: [person] };
    await expect(h.call('popup', 'saveExtraPreferences', 'other', patch)).rejects.toThrow();
    await h.call('popup', 'saveExtraPreferences', account, patch);
    expect((await h.snap()).extraPreferences).toMatchObject(patch);
    await h.call('popup', 'setPrivacyMode', true);
    expect(JSON.stringify(await h.snap())).not.toContain(person.room);
    await expect(h.call('popup', 'saveExtraPreferences', account, patch)).rejects.toThrow();
    await h.call('popup', 'setPrivacyMode', false);
    expect((await h.snap()).extraPreferences).toMatchObject(patch);
});

it('opens only the confirmed room still saved for this colleague', async () => {
    const h = await bootWidget();
    const { account } = (await h.snap()).participantGroups;
    const open = (email = person.email, url = person.room) =>
        h.call('popup', 'openColleagueRoom', account, email, url);
    await h.call('popup', 'saveExtraPreferences', account, { colleagues: [person] });
    await expect(open('other@example.org')).rejects.toThrow();
    await expect(open(person.email, `${person.room}2`)).rejects.toThrow();
    expect(h.prompt).not.toHaveBeenCalled();
    await open();
    expect(h.shell.openExternal).not.toHaveBeenCalled();
    h.prompt.mockResolvedValueOnce({ response: 1 });
    await open();
    const pending = Promise.withResolvers<{ response: number }>();
    h.prompt.mockReturnValueOnce(pending.promise);
    const stale = open();
    await h.call('popup', 'saveExtraPreferences', account, { colleagues: [] });
    pending.resolve({ response: 1 });
    await expect(stale).rejects.toThrow();
    expect(h.shell.openExternal).toHaveBeenCalledExactlyOnceWith(person.room);
});
