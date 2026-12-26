import { currentReminder, joinUrlForActions } from '../shared/events';
import { profileAllows } from '../shared/meeting-extras';
import { reminderToast } from '../shared/toasts';
import { type CalendarEvent } from '../shared/types';

import { openExternal, uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { visibleEvents } from './app-snapshot';
import { appWindows } from './app-windows';
import { calendarEvents, calendarRevision, eventOwner } from './calendar-context';
import { openMeeting } from './event-notifications';
import { NotSent } from './not-sent';
import { warnFromToast } from './outbox-ipc';
import { showPopup } from './popup-window';
import { recordReminders } from './reminder-decisions';
import { reminderAsToast } from './reminder-window';
import { closeAccountToasts, closeReminderToast, hasReminderToast, showToast } from './toasts';

// ---------- Reminder ----------

export function showReminder(due: CalendarEvent[], acknowledge: (events: CalendarEvent[]) => void) {
    const events = due.filter((e) => profileAllows(e, runtime.extras.preferences(eventOwner(e))));
    const suppressed = due.filter((e) => !events.includes(e));
    if (suppressed.length) {
        recordReminders(suppressed, 'suppressed');
        acknowledge(suppressed);
    }
    if (!events.length) return;
    presentReminder(events, (shown) => {
        const current = shown.filter((event) => currentReminder(event, calendarEvents()));
        if (!current.length) return;
        recordReminders(current, 'shown', true);
        acknowledge(current);
    });
}

/** "Check Sent Items" is only for an unclear result: otherwise the organizer certainly knows nothing. */
function lateNoticeFailed(error: unknown, eventId: string) {
    const ru = uiLang() === 'ru';
    const certain = error instanceof NotSent;
    const unclear = ru ? 'Проверьте отправленные письма' : 'Check Sent Items';
    const unsent = ru ? 'Письмо не отправлено' : 'Message not sent';
    const failed = ru ? 'Организатор не предупрежден' : 'Organizer not notified';
    showToast(
        {
            title: certain ? failed : unclear,
            body: certain ? unsent : '',
            buttons: [],
        },
        { onClick: () => openMeeting(eventId) },
    );
}

function presentReminder(events: CalendarEvent[], displayed: (shown: CalendarEvent[]) => void) {
    // Windows can report a failed notification after another calendar sync.
    const fallback = () => {
        const live = events.flatMap((event) => {
            const current = currentReminder(event, calendarEvents());
            return current && Date.parse(current.end) > Date.now() ? [current] : [];
        });
        if (live.length) appWindows.reminderWindow.show(live, displayed);
    };
    if (reminderAsToast(runtime.service.settings.reminderStyle)) {
        // The link the button is labelled with, kept as it was when the toast was written. A sticky
        // notification can wait a long time, and the organizer can change the meeting meanwhile: the
        // button must never open a link the person was not shown. If it changed, the window opens instead.
        const advertised = joinUrlForActions(events[0]);
        const shownEvents = visibleEvents(events);
        const revision = calendarRevision();
        runtime.activeReminderToast = { events, displayed };
        const shown = showToast(
            reminderToast(shownEvents, new Date(), uiLang()),
            {
                onAction: (id, minutes) => {
                    if (runtime.activeReminderToast?.events !== events) return;
                    runtime.activeReminderToast = undefined;
                    switch (id) {
                        case 'join': {
                            const current = calendarEvents().find((e) => e.id === events[0].id);
                            const url = current && joinUrlForActions(current);
                            if (url && advertised && url === advertised) void openExternal(url);
                            else openMeeting(events[0].id);

                            break;
                        }
                        case 'late': {
                            if (shownEvents.length !== 1 || revision !== calendarRevision()) {
                                openMeeting(events[0].id);
                                break;
                            }
                            void warnFromToast(shownEvents[0])
                                .then((sent) => {
                                    if (sent)
                                        showToast(
                                            {
                                                title:
                                                    uiLang() === 'ru'
                                                        ? 'Организатор предупрежден'
                                                        : 'Organizer notified',
                                                body: '',
                                                buttons: [],
                                            },
                                            {},
                                            { silent: true },
                                        );
                                })
                                .catch((error: unknown) => lateNoticeFailed(error, events[0].id));
                            break;
                        }
                        case 'snooze': {
                            runtime.reminders.snooze(events, minutes);
                            break;
                        }
                        case 'open':
                            showPopup();
                            break;
                        // No default
                    }
                },
                onClick: () => {
                    if (runtime.activeReminderToast?.events !== events) return;
                    runtime.activeReminderToast = undefined;
                    openMeeting(events.length === 1 ? events[0].id : undefined);
                },
                onFailed: () => {
                    if (runtime.activeReminderToast?.events !== events) return;
                    runtime.activeReminderToast = undefined;
                    fallback();
                },
                onShown: () => {
                    if (runtime.activeReminderToast?.events === events) displayed(events);
                },
            },
            {
                sticky: true,
                group: 'reminder',
                ...(runtime.service.settings.reminderSound === 'silent' && { silent: true }),
            },
        );
        if (shown) return;
        runtime.activeReminderToast = undefined;
    }
    fallback();
}

export function dropAccountNotifications(id: string) {
    closeAccountToasts(id);
    const keep = (event: CalendarEvent) => event.accountId !== id;
    appWindows.reminderWindow.filter(keep);
    const active = runtime.activeReminderToast;
    if (!active || active.events.every(keep)) return;
    runtime.activeReminderToast = undefined;
    if (!hasReminderToast()) return;
    closeReminderToast();
    const remaining = active.events.filter(keep);
    if (remaining.length) presentReminder(remaining, active.displayed);
}
