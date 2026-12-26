import { beforeEach, expect, it, vi } from 'vitest';

import { registerVacationIpc } from '../src/main/vacation-ipc';
import { type VacationReply } from '../src/shared/vacation';

type Handler = (e: { sender: object }, source: string, input: VacationReply) => Promise<boolean>;
const env = vi.hoisted(() => ({
    handler: undefined as Handler | undefined,
    sender: {},
    settings: { privacyMode: false },
    calendar: { demo: false, ownAddress: vi.fn(), scheduleVacationReply: vi.fn() },
    check: vi.fn(),
    ask: vi.fn(),
    lang: 'en',
}));
vi.mock('../src/main/ipc-handlers', () => ({
    handle: (_name: string, handler: Handler) => {
        env.handler = handler;
    },
}));
vi.mock('../src/main/app-actions', () => ({ uiLang: () => env.lang }));
vi.mock('../src/main/app-runtime', () => ({ runtime: { service: { settings: env.settings } } }));
vi.mock('../src/main/app-windows', () => ({
    appWindows: { calendarWin: { webContents: env.sender } },
}));
vi.mock('../src/main/calendar-context', () => ({
    calendarContext: () => ({ calendar: env.calendar, id: 'work', check: env.check }),
}));
vi.mock('../src/main/meeting-dialogs', () => ({ askNative: env.ask }));
const input = { first: '2030-01-11', last: '2030-01-18', message: 'Back soon' };
beforeEach(() => {
    vi.clearAllMocks();
    env.settings.privacyMode = false;
    env.calendar.ownAddress.mockResolvedValue('me@example.org');
    env.ask.mockResolvedValue(1);
    registerVacationIpc();
});
const invoke = (sender = env.sender, source = 'work') => env.handler!({ sender }, source, input);
it('only allows the calendar for the expected account outside privacy mode', async () => {
    await expect(invoke({})).rejects.toThrow();
    await expect(invoke(env.sender, 'other')).rejects.toThrow();
    env.settings.privacyMode = true;
    await expect(invoke()).rejects.toThrow();
    expect(env.ask).not.toHaveBeenCalled();
});
it('shows address and reply in a native confirmation with cancel as default', async () => {
    env.ask.mockResolvedValueOnce(0);
    expect(await invoke()).toBe(false);
    expect(env.calendar.scheduleVacationReply).not.toHaveBeenCalled();
    expect(await invoke()).toBe(true);
    expect(env.ask.mock.calls[0][0].detail).toContain('Back soon');
    expect(env.ask.mock.calls[0][0].detail).toContain('me@example.org');
    expect(env.ask.mock.calls[0][0].defaultId).toBe(0);
    expect(env.calendar.scheduleVacationReply).toHaveBeenCalledOnce();
});
it('stops when mailbox cannot be confirmed or privacy changes', async () => {
    env.lang = 'ru';
    env.calendar.ownAddress.mockResolvedValueOnce(undefined);
    await expect(invoke()).rejects.toThrow();
    env.ask.mockImplementationOnce(() => {
        env.settings.privacyMode = true;
        return 1;
    });
    await expect(invoke()).rejects.toThrow();
    expect(env.calendar.scheduleVacationReply).not.toHaveBeenCalled();
});
