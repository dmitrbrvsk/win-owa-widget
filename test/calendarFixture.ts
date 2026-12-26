import { afterEach, vi } from 'vitest';

import { CalendarService, STALE_MEETING_MESSAGE } from '../src/main/calendar-service';
import { NoteBook } from '../src/shared/notes';
import { ParticipantGroupBook } from '../src/shared/participant-groups';
import { type CalendarEvent } from '../src/shared/types';

import { connectedSettings } from './connectedSettings';

const remote = vi.hoisted(() => ({
    fetchCalendarView: vi.fn(),
    fetchDetails: vi.fn(),
    verifyCalendarItem: vi.fn(),
    createMeeting: vi.fn(),
    updateMeeting: vi.fn(),
    cancelMeeting: vi.fn(),
    deleteCancelled: vi.fn(),
    respond: vi.fn(),
    resolveNames: vi.fn(),
    ownAddress: vi.fn(),
    personProfile: vi.fn(),
    organizationHierarchy: vi.fn(),
    dispose: vi.fn(),
}));
vi.mock('../src/main/owa/client', () => ({
    OwaClient: class {
        constructor() {
            Object.assign(this, remote);
        }
    },
}));
vi.mock('../src/main/owa/http', async () => import('../src/main/owa/errors'));
vi.mock('../src/main/log', () => ({
    log: { warn: vi.fn(), info: vi.fn() },
    describeError: () => '',
}));
vi.mock('../src/main/account-migration', () => ({
    migrateAccountData: vi.fn(),
    incompleteAccountMigration: () => false,
}));
vi.mock('../src/main/store', () => ({
    loadParticipantGroups: () => new ParticipantGroupBook(),
    loadNotes: () => new NoteBook(),
    saveParticipantGroups: () => true,
    saveNotes: () => false,
}));
const draft = {
    title: 'Review',
    start: '2027-01-11T09:00:00Z',
    end: '2027-01-11T10:00:00Z',
    body: 'Agenda',
    location: 'A',
    requiredAttendees: [],
    optionalAttendees: [],
    recurrence: { kind: 'none' } as const,
};
const before = { ...draft, id: 'id', changeKey: 'key' };
const event: CalendarEvent = {
    ...before,
    platform: 'generic',
    isCancelled: false,
    isAllDay: false,
    isRecurring: false,
    isOrganizer: true,
    responseType: 'organizer',
    categories: [],
};
const address = 'guest@example.org';
function setup(item: CalendarEvent = event, demo = false) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-11T08:00:00Z'));
    const profile = {
        partition: 'test',
        settings: connectedSettings(),
        loadPassword: vi.fn(),
        loadCache: () => [item],
        saveCache: vi.fn(),
        clearCache: vi.fn(),
        saveSettings: vi.fn(),
    };
    remote.fetchCalendarView.mockResolvedValue([item]);
    remote.fetchDetails.mockResolvedValue({
        attendees: [{ kind: 'required', email: address }, { kind: 'optional' }],
    });
    const service = new CalendarService(demo, () => true, profile);
    return { profile, service };
}
afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.resetAllMocks();
});

export { setup, remote, event, draft, before, address, STALE_MEETING_MESSAGE };
