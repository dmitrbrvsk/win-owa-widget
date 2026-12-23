import { expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import { ReminderScheduler } from '../src/main/reminders';

const start = Date.parse('2027-01-11T09:00:00Z');
const at = (seconds: number) => new Date(start + seconds * 1000);
const event = { ...demoEvents()[2], start: at(0).toISOString(), end: at(1800).toISOString() };

it.each([
    [-60, 5],
    [0, 10],
    [35, 5],
    [35, 15],
])('waits the full snooze from offset %i for %i minutes', (offset, minutes) => {
    const show = vi.fn();
    const missed = vi.fn();
    const scheduler = new ReminderScheduler(
        () => [event],
        () => 5,
        show,
        { missed },
    );
    scheduler.snooze([event], minutes, at(offset));
    const due = offset + minutes * 60;
    scheduler.tick(at(offset + 31));
    scheduler.tick(at(due - 1));
    expect(show).not.toHaveBeenCalled();
    scheduler.tick(at(due));
    expect(show).toHaveBeenCalledOnce();
    scheduler.tick(at(due + 10));
    expect(show).toHaveBeenCalledOnce();
    expect(missed).not.toHaveBeenCalled();
});

it('does not repeat a snoozed reminder after the meeting ends', () => {
    const show = vi.fn();
    const scheduler = new ReminderScheduler(
        () => [event],
        () => 5,
        show,
    );
    scheduler.snooze([event], 5, at(1600));
    scheduler.tick(at(1900));
    expect(show).not.toHaveBeenCalled();
});
