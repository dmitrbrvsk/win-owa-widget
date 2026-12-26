import { expect, it, vi } from 'vitest';

import { DEFAULT_PREFERENCES, mergeExtraPreferences } from '../src/shared/meeting-extras';

import { online } from './onlineWidget';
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

it('lets Electron report the hidden popup to the availability poller', async () => {
    const h = await bootWidget();
    expect(h.win('popup').options).not.toMatchObject({
        webPreferences: { backgroundThrottling: false },
    });
});

it.each(['privacy', 'hide', 'settings'])(
    'checks a pending availability request again after %s',
    async (mode) => {
        const h = await online();
        h.win('popup').show();
        const pending = Promise.withResolvers<void>();
        const started = Promise.withResolvers<void>();
        h.client.getAvailability.mockImplementationOnce(async (emails, start, end) => {
            started.resolve();
            await pending.promise;
            return {
                start: start.toISOString(),
                end: end.toISOString(),
                slotMinutes: 30,
                people: emails.map((email) => ({ email, digits: '0'.repeat(48) })),
            };
        });
        const check = () =>
            h.call(
                mode === 'settings' ? 'settings' : 'popup',
                'getAvailability',
                {
                    emails: [person.email],
                    start: '2027-01-11T00:00:00Z',
                    end: '2027-01-12T00:00:00Z',
                },
                h.account,
            );
        const first = check();
        await started.promise;
        const second = check();
        const results = Promise.allSettled([first, second]);
        if (mode === 'hide') {
            h.win('popup').hide();
        } else {
            await h.call('popup', 'setPrivacyMode', true);
        }
        pending.resolve();
        await results;
        expect(h.client.getAvailability).toHaveBeenCalledTimes(1);
        expect((await results)[1].status).toBe('rejected');
    },
);

it('does not poll another account for favorites in the tray', async () => {
    const h = await online();
    h.win('popup').show();
    await h.call('settings', 'addAccount', {
        serverUrl: 'secondary.example.org',
        label: 'Secondary',
        username: '',
    });
    await h.call(
        'popup',
        'getAvailability',
        { emails: [person.email], start: '2027-01-11T00:00:00Z', end: '2027-01-12T00:00:00Z' },
        h.account,
    );
    expect(h.client.getAvailability).toHaveBeenCalledTimes(1);
    expect(h.client.getAvailability.mock.calls[0][0]).toEqual([person.email]);
});

it.each(['privacy', 'hide'])('rejects late and new directory lookups after %s', async (mode) => {
    const h = await online();
    h.win('popup').show();
    const { runtime } = await import('../src/main/app-runtime');
    const pending = Promise.withResolvers<Array<{ name: string; email: string }>>();
    const resolve = vi
        .spyOn(runtime.accounts!.primary, 'resolvePeople')
        .mockReturnValue(pending.promise);
    const search = () => h.call('popup', 'resolvePeople', 'alex', h.account);
    const inFlight = search();
    if (mode === 'privacy') await h.call('popup', 'setPrivacyMode', true);
    else h.win('popup').hide();
    pending.resolve([person]);
    expect(await inFlight).toEqual([]);
    expect(await search()).toEqual([]);
    expect(resolve).toHaveBeenCalledTimes(1);
});
