import { beforeEach, expect, it, vi } from 'vitest';

import { registerColleagueIpc } from '../src/main/colleague-ipc';
import { IPC } from '../src/shared/types';

type Handler = (
    event: { sender: object },
    owner: string,
    address: string,
    change?: { base: string; note: string },
) => unknown;
const env = vi.hoisted(() => ({
    handlers: new Map<string, Handler>(),
    sender: {},
    settings: { privacyMode: false },
    calendar: {
        local: { assertWritable: vi.fn() },
        personProfile: vi.fn(),
        organizationHierarchy: vi.fn(),
    },
    extras: { preferences: vi.fn(), colleagueNote: vi.fn(), saveColleagueNote: vi.fn() },
    check: vi.fn(),
}));
vi.mock('../src/main/ipc-handlers', () => ({
    handle: (name: string, handler: Handler) => env.handlers.set(name, handler),
}));
vi.mock('../src/main/app-runtime', () => ({
    runtime: { service: { settings: env.settings }, extras: env.extras },
}));
vi.mock('../src/main/app-windows', () => ({ appWindows: { popup: { webContents: env.sender } } }));
vi.mock('../src/main/calendar-context', () => ({
    calendarContext: () => ({ calendar: env.calendar, check: env.check }),
    extrasOwner: () => 'work',
}));
const address = 'sam@example.org';
const popup = { sender: env.sender };
const profile = () => env.handlers.get(IPC.colleagueProfile)!(popup, 'work', address);
beforeEach(() => {
    vi.clearAllMocks();
    env.settings.privacyMode = false;
    env.extras.preferences.mockReturnValue({ colleagues: [{ email: address }] });
    env.calendar.personProfile.mockResolvedValue({
        name: 'Sam',
        title: 'Designer',
        inDirectory: true,
    });
    env.calendar.organizationHierarchy.mockResolvedValue({
        manager: { name: 'Pat' },
        managementChain: [{ name: 'Pat' }],
        directReports: [],
        peers: [{ name: 'Taylor' }],
        inDirectory: true,
    });
    registerColleagueIpc();
});
it('allows note reads and guarded writes only from the popup for the saved contact', () => {
    const note = env.handlers.get(IPC.colleagueNote)!;
    env.extras.colleagueNote.mockReturnValue('old');
    expect(note(popup, 'work', address)).toBe('old');
    expect(env.calendar.local.assertWritable).not.toHaveBeenCalled();
    note(popup, 'work', address, { base: 'old', note: 'new' });
    expect(env.calendar.local.assertWritable).toHaveBeenCalledOnce();
    expect(env.extras.saveColleagueNote).toHaveBeenCalledWith('work', address, 'old', 'new');
    expect(() => note({ sender: {} }, 'work', address)).toThrow();
    expect(() => note(popup, 'other', address)).toThrow();
    expect(() => note(popup, 'work', 'unknown@example.org')).toThrow();
    expect(() => note(popup, 'work', 'bad')).toThrow();
    env.settings.privacyMode = true;
    expect(() => note(popup, 'work', address)).toThrow();
    expect(env.extras.colleagueNote).toHaveBeenCalledOnce();
});
it('returns display fields and partial results when one directory service fails', async () => {
    expect(await profile()).toMatchObject({
        name: 'Sam',
        title: 'Designer',
        manager: 'Pat',
        chain: ['Pat'],
        peers: ['Taylor'],
        reports: [],
        partial: false,
    });
    env.calendar.personProfile.mockRejectedValueOnce(new Error('offline'));
    expect(await profile()).toMatchObject({ manager: 'Pat', partial: true });
    env.calendar.organizationHierarchy.mockRejectedValueOnce(new Error('offline'));
    expect(await profile()).toMatchObject({ name: 'Sam', chain: [], peers: [], partial: true });
});
it('stops if privacy changes during lookup and releases the gate on failure', async () => {
    env.calendar.personProfile.mockImplementationOnce(async () => {
        env.settings.privacyMode = true;
        return {};
    });
    await expect(profile()).rejects.toThrow();
    expect(env.calendar.organizationHierarchy).not.toHaveBeenCalled();
    env.settings.privacyMode = false;
    env.calendar.organizationHierarchy.mockImplementationOnce(async () => {
        env.extras.preferences.mockReturnValue({});
        return {};
    });
    await expect(profile()).rejects.toThrow('Favorite unavailable');
    expect(env.calendar.organizationHierarchy).toHaveBeenCalledOnce();
});
