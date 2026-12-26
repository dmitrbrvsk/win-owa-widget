import { beforeEach, expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import {
    previousReminderDecisions,
    recordedReminders,
    recordReminders,
    reminderMinutesForEvents,
    reminderStorageOwner,
} from '../src/main/reminder-decisions';
import { decisionKey, reminderKey } from '../src/main/reminders';

const context = vi.hoisted(() => ({
    account: { id: 'work' },
    has: vi.fn(),
    sourceId: vi.fn(),
    owner: vi.fn(),
    history: vi.fn(),
    preferences: vi.fn(),
    record: vi.fn(),
    events: vi.fn(),
    load: vi.fn(),
}));
vi.mock('../src/main/app-runtime', () => ({
    runtime: {
        service: { settings: { reminderMinutes: 15, privacyMode: true } },
        accounts: {
            has: context.has,
            calendar: (id: string) => ({ id }),
            sourceId: context.sourceId,
            summaries: () => [context.account, { id: 'home' }],
        },
        extras: {
            preferences: context.preferences,
            record: context.record,
            reminderKeys: context.history,
        },
    },
}));
vi.mock('../src/main/account-profiles', () => ({ MIGRATED_ACCOUNT_ID: 'work' }));
vi.mock('../src/main/calendar-context', () => ({
    calendarEvents: context.events,
    eventOwner: context.owner,
    extrasOwner: (account: { id: string }) => account.id,
    groupEvents: (items: unknown[]) => new Map([['work', items]]),
}));
vi.mock('../src/main/reminder-storage', () => ({ loadReminderState: context.load }));

const event = { ...demoEvents()[0], id: 'scoped', accountId: 'work' };
beforeEach(() => {
    vi.clearAllMocks();
    context.has.mockReturnValue(true);
    context.owner.mockReturnValue('work');
    context.sourceId.mockReturnValue('original');
});

it('reuses a saved dismissal only for the migrated mailbox, owner, event and occurrence', () => {
    // Arrange
    const saved = { expiresAt: Date.now() + 60_000 };
    context.load.mockReturnValue(new Map([[decisionKey(`original|${event.start}`), saved]]));

    // Act
    const previous = previousReminderDecisions()!;
    const restored = previous(event);
    const foreign = previous({ ...event, accountId: 'home' });
    const moved = previous({ ...event, start: '2029-01-01T10:00:00Z' });
    context.owner.mockReturnValueOnce('new-owner');
    const changed = previous(event);
    context.sourceId.mockReturnValueOnce(undefined);
    const unknown = previous(event);

    // Assert
    expect(context.load).toHaveBeenCalledWith('work');
    expect(restored).toEqual(saved);
    expect([foreign, moved, changed, unknown]).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
    ]);
});

it('keeps previous reminder keys and translates matching history to scoped ids', () => {
    // Arrange
    const raw = `original|${event.start}`;
    context.events.mockReturnValue([event]);
    context.history.mockReturnValue(new Set([raw]));

    // Act
    const result = recordedReminders();

    // Assert
    expect(result).toEqual(new Set([raw, reminderKey(event)]));
    expect(reminderStorageOwner()).toBe('calendar-accounts-v1');
});

it('uses each owner’s preferences for smart and fixed reminders', () => {
    // Arrange
    context.preferences.mockImplementation((id: string) => ({
        smart: id === 'work',
        important: 30,
        normal: 10,
        recurring: 5,
    }));

    // Act
    const lead = reminderMinutesForEvents();
    if (typeof lead !== 'function') throw new TypeError('Expected per-event reminder time');
    const work = lead({ ...event, important: true });
    context.owner.mockReturnValue('home');
    const home = lead({ ...event, important: true });

    // Assert
    expect(work).toBe(30);
    expect(home).toBe(15);
});

it('leaves meeting titles out of history in privacy mode', () => {
    // Arrange
    const privateEvent = { ...event, title: 'Internal meeting' };

    // Act
    recordReminders([privateEvent], 'shown', true);

    // Assert
    expect(context.record).toHaveBeenCalledWith('work', [
        expect.objectContaining({ title: '', displayConfirmed: true }),
    ]);
});
