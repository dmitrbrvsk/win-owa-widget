import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { registerOutbox, warnFromToast, warnOrganizer } from '../src/main/outbox-ipc';
import { OwaError } from '../src/main/owa/errors';
import { IPC } from '../src/shared/types';

import { event } from './mcpCatalogFixtures';

const env = vi.hoisted(() => {
    const send = vi.fn();
    const calendar = {
        settings: {
            account: {
                serverUrl: 'https://owa.example.com',
                username: 'me@example.com',
                useWindowsAuth: false,
            },
            privacyMode: false,
        },
        sync: { phase: 'ok' },
        accountRevision: 1,
        demo: false,
        withMail: async (
            call: (client: { send: typeof send }) => Promise<void>,
            guard: () => void,
        ) => {
            guard();
            await call({ send });
        },
    };
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    return {
        calendar,
        send,
        ask: vi.fn(),
        sender: {},
        popup: {},
        events: vi.fn(),
        handlers,
        save: vi.fn(),
    };
});
vi.mock('electron', () => ({ net: { isOnline: () => true } }));
vi.mock('../src/main/app-runtime', () => ({
    runtime: {
        service: env.calendar,
        extras: { preferences: () => ({ colleagues: [{ email: 'dev@example.com' }] }) },
        accounts: {
            primaryId: 'work',
            has: (id: string) => id === 'work',
            profile: () => ({}),
            calendar: () => env.calendar,
            summaries: () => [{ id: 'work' }],
            on: vi.fn(),
        },
    },
}));
vi.mock('../src/main/calendar-context', () => ({
    calendarEvents: env.events,
    eventTarget: () => ({ calendar: env.calendar }),
}));
vi.mock('../src/main/app-actions', () => ({ uiLang: () => 'en' }));
vi.mock('../src/main/app-windows', () => ({
    appWindows: { popup: { webContents: env.popup }, calendarWin: { webContents: env.sender } },
}));
vi.mock('../src/main/meeting-dialogs', () => ({ askNative: env.ask }));
vi.mock('../src/main/ipc-handlers', () => ({
    handle: (name: string, handler: (...args: unknown[]) => unknown) =>
        env.handlers.set(name, handler),
}));
vi.mock('../src/main/toasts', () => ({ showToast: vi.fn() }));
vi.mock('../src/main/outbox-storage', async () => {
    const { Outbox } = await import('../src/main/outbox');
    return { openOutbox: () => new Outbox([], env.save) };
});

const meeting = event({ organizerEmail: 'organizer@example.com' });
const payload = { subject: 'Review', to: ['dev@example.com'], cc: [], body: 'Hello', undo: 10 };
beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(meeting.start));
    env.events.mockReturnValue([meeting]);
    env.ask.mockResolvedValue(1);
    env.calendar.settings.privacyMode = false;
    env.calendar.sync.phase = 'ok';
    registerOutbox();
});
afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
});

it('sends a single late notice to the organizer after native approval without RSVP', async () => {
    await warnOrganizer(meeting.id, 10);
    expect(env.ask.mock.calls[0][0]).toMatchObject({
        defaultId: 0,
        detail: expect.stringContaining('organizer@example.com') as unknown,
    });
    expect(env.send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            to: [meeting.organizerEmail],
            body: expect.stringContaining('10 minutes') as unknown,
        }),
    );
    expect(meeting.responseType).toBe('accepted');
});

it('rejects stale targets, private requests, untrusted windows and cancelled confirmations', async () => {
    env.ask.mockResolvedValueOnce(0);
    expect(await warnOrganizer(meeting.id, 5)).toBe(false);
    env.ask.mockImplementationOnce(() => {
        env.events.mockReturnValue([{ ...meeting, organizerEmail: 'other@example.com' }]);
        return 1;
    });
    await expect(warnOrganizer(meeting.id, 5)).rejects.toThrow();
    const enqueue = env.handlers.get(IPC.queueLetter)!;
    await expect(enqueue({ sender: {} }, 'work', payload)).rejects.toThrow();
    env.calendar.settings.privacyMode = true;
    await expect(enqueue({ sender: env.sender }, 'work', payload)).rejects.toThrow();
    expect(env.send).not.toHaveBeenCalled();
    expect(env.save).not.toHaveBeenCalled();
});

it('waits after confirmation and postpones an overdue item until connected with privacy off', async () => {
    const enqueue = env.handlers.get(IPC.queueLetter)!;
    const context = { sender: env.sender };
    await enqueue(context, 'work', payload);
    await vi.advanceTimersByTimeAsync(9000);
    expect(env.send).not.toHaveBeenCalled();
    env.calendar.settings.privacyMode = true;
    await vi.advanceTimersByTimeAsync(2000);
    env.calendar.settings.privacyMode = false;
    env.calendar.sync.phase = 'error';
    await vi.advanceTimersByTimeAsync(3000);
    expect(env.send).not.toHaveBeenCalled();
    env.calendar.sync.phase = 'ok';
    await vi.advanceTimersByTimeAsync(2000);
    expect(env.send).toHaveBeenCalledOnce();
    expect(env.handlers.get(IPC.listLetters)!(context, 'work')).toEqual([]);
});

it('accepts a single native click only for the advertised organizer and fixed five-minute message', async () => {
    await warnFromToast(meeting);
    expect(env.ask).not.toHaveBeenCalled();
    expect(env.send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            to: [meeting.organizerEmail],
            body: expect.stringContaining('5 minutes') as unknown,
        }),
    );
    env.events.mockReturnValue([{ ...meeting, organizerEmail: 'new@example.com' }]);
    await expect(warnFromToast(meeting)).rejects.toThrow('Meeting changed');
    expect(env.send).toHaveBeenCalledOnce();
    env.ask.mockResolvedValueOnce(0);
    const handler = env.handlers.get(IPC.warnOrganizer)!;
    expect(await handler({ sender: env.sender }, meeting.id, 5, true)).toBe(false);
    expect(env.ask).toHaveBeenCalledOnce();
    expect(env.send).toHaveBeenCalledOnce();
});

it('pauses a scheduled letter if privacy starts while it waits for the mail connection', async () => {
    const context = { sender: env.sender };
    await env.handlers.get(IPC.queueLetter)!(context, 'work', payload);
    vi.spyOn(env.calendar, 'withMail').mockImplementationOnce(async (_call, guard) => {
        env.calendar.settings.privacyMode = true;
        guard();
    });
    await vi.advanceTimersByTimeAsync(12_000);
    expect(env.send).not.toHaveBeenCalled();
    env.calendar.settings.privacyMode = false;
    expect(env.handlers.get(IPC.listLetters)!(context, 'work')).toMatchObject([
        { status: 'waiting' },
    ]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(env.send).toHaveBeenCalledOnce();
    expect(env.handlers.get(IPC.listLetters)!(context, 'work')).toEqual([]);
});

it.each([
    ['net::ERR_NAME_NOT_RESOLVED', 'waiting', 2],
    ['net::ERR_CONNECTION_RESET', 'unknown', 1],
] as const)(
    'resends after %s only if the letter certainly never left',
    async (detail, status, attempts) => {
        const context = { sender: env.sender };
        await env.handlers.get(IPC.queueLetter)!(context, 'work', payload);
        env.send.mockRejectedValueOnce(new OwaError('network', 'Offline', undefined, detail));
        await vi.advanceTimersByTimeAsync(12_000);
        expect(env.handlers.get(IPC.listLetters)!(context, 'work')).toMatchObject([{ status }]);
        expect(env.send).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(env.send).toHaveBeenCalledTimes(attempts);
        const left = env.handlers.get(IPC.listLetters)!(context, 'work') as Array<{ id: string }>;
        for (const { id } of left) env.handlers.get(IPC.cancelLetter)!(context, 'work', id);
    },
);

it('does not retry a rejected sign-in', async () => {
    const context = { sender: env.sender };
    await env.handlers.get(IPC.queueLetter)!(context, 'work', payload);
    env.send.mockRejectedValueOnce(new OwaError('auth', 'Denied', 401));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(env.send).toHaveBeenCalledOnce();
    expect(env.handlers.get(IPC.listLetters)!(context, 'work')).toMatchObject([
        { status: 'failed' },
    ]);
});
it('limits popup mail to one saved favorite and keeps outbox access calendar-only', async () => {
    const send = env.handlers.get(IPC.queueLetter)!;
    const context = { sender: env.popup };
    for (const invalid of [
        { ...payload, to: ['other@example.org'] },
        { ...payload, cc: ['copy@example.org'] },
        { ...payload, at: Date.now() + 60_000 },
    ]) {
        const result = send(context, 'work', invalid);
        // eslint-disable-next-line no-await-in-loop -- check each independent rejection
        await expect(result).rejects.toThrow('Favorite unavailable');
    }
    expect(() => env.handlers.get(IPC.listLetters)!(context, 'work')).toThrow();
    expect(env.ask).not.toHaveBeenCalled();
    env.ask.mockResolvedValueOnce(0);
    await expect(send(context, 'work', payload)).resolves.toBeNull();
    expect(env.ask).toHaveBeenCalledOnce();
});
