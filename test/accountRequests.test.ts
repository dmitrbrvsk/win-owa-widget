import { expect, it, vi } from 'vitest';

import { CalendarService } from '../src/main/calendar-service';
import { OwaError } from '../src/main/owa/errors';
import { type CalendarEvent } from '../src/shared/types';

import { event, wire } from './accountRequestsFixtures';

// Install mocks before the modules under test, independent of import sorting.
await vi.hoisted(async () => {
    await import('./accountRequestsMocks');
});

it('clears meetings and ignores an old sync after switching accounts', async () => {
    const service = new CalendarService(false);
    service.events = [event];
    const oldSync = service.syncNow();
    await service.applySettings({
        password: 'synthetic-new-account-password',
        settings: {
            ...service.settings,
            account: { ...service.settings.account, username: 'new-account' },
        },
    });
    expect(service.settings.account.username).toBe('new-account');
    expect(service.events).toEqual([]);
    expect(wire.clients).toEqual(['SSO', 'new-account']);
    expect(wire.jobs).toHaveLength(2);
    const laterOldMeeting = { ...event, id: 'late-old-account-reply' };
    wire.jobs[0].resolve([laterOldMeeting]);
    await oldSync;
    expect(service.events).toEqual([]);
    expect(
        wire.cache.mock.calls.some(([events]) =>
            events?.some((e: CalendarEvent) => e.id === laterOldMeeting.id),
        ),
    ).toBe(false);
    const newMeeting = { ...event, id: 'new-account-meeting' };
    wire.jobs[1].resolve([newMeeting]);
    await service.syncNow();
    expect(service.events).toEqual([newMeeting]);
});

it('does not latch the replacement account after an old authentication error', async () => {
    const service = new CalendarService(false);
    const oldSync = service.syncNow();
    await service.applySettings({
        settings: {
            ...service.settings,
            account: { ...service.settings.account, username: 'new-account' },
        },
    });
    wire.jobs[0].reject(new OwaError('auth', 'Old credentials failed'));
    await oldSync;
    expect(wire.jobs).toHaveLength(2);
    wire.jobs[1].resolve([]);
    await service.syncNow();
    expect(service.sync.phase).toBe('ok');
});

it('blocks details, replies and availability after a wrong password', async () => {
    const service = new CalendarService(false);
    service.events = [event];
    const sync = service.syncNow();
    wire.jobs[0].reject(new OwaError('auth', 'Rejected'));
    await sync;
    await service.syncNow();
    expect(wire.jobs).toHaveLength(1); // Latch works for refresh.
    for (let i = 0; i < 2; i++) {
        // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
        await expect(service.details(event.id)).rejects.toThrow(/Вход в Exchange/);
        // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
        await expect(service.respond(event.id, 'accept')).rejects.toThrow(/Вход в Exchange/);
        // eslint-disable-next-line no-await-in-loop -- Sequential requests exercise state transitions and retry limits in order.
        await expect(
            service.availability({
                emails: ['test@example.com'],
                start: event.start,
                end: event.end,
            }),
        ).rejects.toThrow(/Вход в Exchange/);
    }
    expect(wire.details).not.toHaveBeenCalled();
    expect(wire.respond).not.toHaveBeenCalled();
    expect(wire.availability).not.toHaveBeenCalled();
});

it.each(['details', 'respond', 'availability'] as const)(
    'latches all subsequent operations after %s rejects credentials',
    async (operation) => {
        const service = new CalendarService(false);
        service.events = [event];
        const sync = service.syncNow();
        wire.jobs[0].resolve([event]);
        await sync;
        const call = () => {
            if (operation === 'details') return service.details(event.id);
            if (operation === 'respond') return service.respond(event.id, 'accept');
            return service.availability({
                emails: ['test@example.com'],
                start: event.start,
                end: event.end,
            });
        };
        await expect(call()).rejects.toThrow('Rejected');
        await expect(call()).rejects.toThrow(/Вход в Exchange/);
        await service.syncNow();
        expect(wire[operation]).toHaveBeenCalledOnce();
        expect(wire.jobs).toHaveLength(1);
        expect(service.sync.errorKind).toBe('auth');
    },
);

it.each([false, true])(
    'discards late details and their errors after an account change (error=%s)',
    async (fail) => {
        const service = new CalendarService(false);
        service.events = [event];
        const first = service.syncNow();
        wire.jobs[0].resolve([event]);
        await first;
        const details = Promise.withResolvers<unknown>();
        wire.details.mockReturnValueOnce(details.promise);
        const pending = service.details(event.id);
        const checked = expect(pending).rejects.toThrow(/Аккаунт изменился/);
        await service.applySettings({
            settings: {
                ...service.settings,
                account: { ...service.settings.account, username: 'new-account' },
            },
        });
        if (fail) details.reject(new OwaError('auth', 'Old password'));
        else details.resolve({ attendees: [], bodyText: 'Old private details' });
        await checked;
        wire.jobs[1].resolve([]);
        await service.syncNow();
        expect(service.sync.phase).toBe('ok');
    },
);

it('an old sync finalizer cannot remove the replacement sync lock', async () => {
    const service = new CalendarService(false);
    const old = service.syncNow();
    await service.applySettings({
        settings: {
            ...service.settings,
            account: { ...service.settings.account, username: 'new-account' },
        },
    });
    wire.jobs[0].resolve([]);
    await old;
    const current = service.syncNow();
    expect(wire.jobs).toHaveLength(2);
    wire.jobs[1].resolve([]);
    await current;
});
