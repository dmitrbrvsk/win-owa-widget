import { type EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import {
    closeAccountToasts,
    closeAllToasts,
    closeReminderToast,
    hasReminderToast,
    showToast,
} from '../src/main/toasts';
import { reminderToast } from '../src/shared/toasts';

const notices = vi.hoisted(
    () => [] as Array<EventEmitter & { close: ReturnType<typeof vi.fn>; options: object }>,
);
vi.mock('electron', async () => {
    const { EventEmitter: Emitter } = await import('node:events');
    return {
        Notification: class extends Emitter {
            static isSupported() {
                return true;
            }
            close = vi.fn();
            show = vi.fn();
            constructor(readonly options: object) {
                super();
                notices.push(this);
            }
        },
    };
});
vi.mock('../src/main/log', () => ({
    log: { warn: vi.fn(), info: vi.fn() },
    describeError: String,
}));
afterEach(() => {
    closeAllToasts();
    notices.length = 0;
});
function reminder() {
    return reminderToast([demoEvents()[2]], new Date(), 'en');
}
it.each(['event', 'positional'])('handles a single snooze action through the %s API', (mode) => {
    // Arrange
    const onAction = vi.fn();
    showToast(reminder(), { onAction }, { sticky: true, group: 'reminder' });
    const notice = notices[0];

    // Act
    notice.emit('action', {}, 99);
    if (mode === 'event') notice.emit('action', { actionIndex: 2, selectionIndex: 1 });
    else notice.emit('action', {}, 2, 1);
    notice.emit('action', {}, 1);

    // Assert
    expect(notice.options).toMatchObject({ timeoutType: 'never' });
    expect(onAction).toHaveBeenCalledExactlyOnceWith('snooze', 10);
});

it('closes reminders for the intended account and keeps unrelated notifications', () => {
    // Arrange
    showToast(reminder(), {}, { accountId: 'home' });
    showToast(reminder(), {}, { accountId: 'work', group: 'reminder' });

    // Act
    closeAccountToasts('home');
    const active = hasReminderToast();
    closeReminderToast();
    const cleared = hasReminderToast();

    // Assert
    expect(active).toBe(true);
    expect(cleared).toBe(false);
    for (const notice of notices) expect(notice.close).toHaveBeenCalledOnce();
});

it('ignores late failures after replacement and falls back once on a live failure', () => {
    // Arrange
    const onFailed = vi.fn();
    const onClick = vi.fn();
    showToast(reminder(), { onFailed }, { group: 'reminder' });
    showToast(reminder(), { onClick, onFailed }, { group: 'reminder' });

    // Act
    notices[0].emit('failed', {}, 'late');
    notices[1].emit('click');
    notices[1].emit('failed', {}, 'lost');
    notices[1].emit('failed', {}, 'duplicate');

    // Assert
    expect(onClick).toHaveBeenCalledOnce();
    expect(onFailed).toHaveBeenCalledOnce();
    expect(hasReminderToast()).toBe(false);
});
