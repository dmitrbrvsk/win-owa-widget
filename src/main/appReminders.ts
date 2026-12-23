import { joinUrlForActions } from '../shared/events';
import { profileAllows } from '../shared/meetingExtras';
import { reminderToast } from '../shared/toasts';
import { type CalendarEvent } from '../shared/types';

import { openExternal, uiLang } from './appActions';
import { runtime } from './appRuntime';
import { visibleEvents } from './appSnapshot';
import { appWindows } from './appWindows';
import { calendarEvents, calendarRevision, eventOwner } from './calendarContext';
import { openMeeting } from './eventNotifications';
import { warnFromToast } from './outboxIpc';
import { showPopup } from './popupWindow';
import { recordReminders } from './reminderDecisions';
import { reminderAsToast } from './reminderWindow';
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
    const revision = calendarRevision();
    presentReminder(events, (shown) => {
        const current =
            revision === calendarRevision()
                ? shown
                : shown.filter((event) => calendarEvents().some(({ id }) => id === event.id));
        if (!current.length) return;
        recordReminders(current, 'shown', true);
        acknowledge(current);
    });
}

function presentReminder(events: CalendarEvent[], displayed: (shown: CalendarEvent[]) => void) {
    const fallback = () => appWindows.reminderWindow.show(events, displayed);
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
                                .catch(() =>
                                    showToast(
                                        {
                                            title:
                                                uiLang() === 'ru'
                                                    ? 'Проверьте отправленные письма'
                                                    : 'Check Sent Items',
                                            body: '',
                                            buttons: [],
                                        },
                                        {},
                                    ),
                                );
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
            { sticky: true, group: 'reminder' },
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
