import { vi } from 'vitest';

import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { NoteBook } from '../src/shared/notes';
import { ParticipantGroupBook } from '../src/shared/participantGroups';
import { type CalendarEvent } from '../src/shared/types';

const wire = vi.hoisted(() => ({
    jobs: [] as Array<{
        resolve: (events: CalendarEvent[]) => void;
        reject: (error: unknown) => void;
        signal?: AbortSignal;
    }>,
    clearFails: false,
    settingsFail: false,
    notesFail: false,
    password: undefined as string | undefined,
    clients: [] as string[],
    details: vi.fn(),
    respond: vi.fn(),
    availability: vi.fn(),
    cache: vi.fn<(...args: [CalendarEvent[]]) => void>(),
}));

vi.mock('../src/main/log', () => ({
    log: { info: vi.fn(), warn: vi.fn() },
    describeError: () => 'redacted',
}));

// This suite isolates network/service behavior; real profile migration has separate tests.
vi.mock('../src/main/accountMigration', () => ({
    migrateAccountData: () => {},
    incompleteAccountMigration: () => false,
}));

vi.mock('../src/main/store', () => ({
    loadSettings: () => structuredClone(DEFAULT_SETTINGS),
    hasUnassignedNotes: () => false,
    loadNotes: () => new NoteBook(),
    loadParticipantGroups: () => new ParticipantGroupBook(),
    loadEventCache: () => [],
    loadPassword: () => wire.password,
    saveSettings: () => {
        if (wire.settingsFail) throw new Error('Disk full');
    },
    saveParticipantGroups: () => true,
    saveNotes: () => {
        if (wire.notesFail) throw new Error('Notes unavailable');
        return true;
    },
    saveEventCache: (events: CalendarEvent[]) => wire.cache(events),
    clearEventCache: () => {
        if (wire.clearFails) throw new Error('Access denied');
    },
    savePassword: (password: string | undefined) => {
        wire.password = password;
        return !!password;
    },
}));

vi.mock('../src/main/owa/http', async () => {
    const { OwaError: MockOwaError } = await import('../src/main/owa/errors');
    return { OwaError: MockOwaError };
});

vi.mock('../src/main/owa/client', () => ({
    OwaClient: class {
        constructor(opts: { username?: string }) {
            wire.clients.push(opts.username ?? 'SSO');
        }
        // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Mock interface delegates to shared test state instead of a real Electron session.
        fetchCalendarView = (_start: Date, _end: Date, signal?: AbortSignal) =>
            new Promise<CalendarEvent[]>((resolve, reject) => {
                wire.jobs.push({ resolve, reject, signal });
            });
        // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Mock interface delegates to shared test state instead of a real Electron session.
        fetchDetails = () => wire.details();
        // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Mock interface delegates to shared test state instead of a real Electron session.
        respond = () => wire.respond();
        // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Mock interface delegates to shared test state instead of a real Electron session.
        getAvailability = () => wire.availability();
        // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Mock interface delegates to shared test state instead of a real Electron session.
        dispose = () => {};
    },
}));

export { wire };
