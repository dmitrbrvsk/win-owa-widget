import { type CallAlert, callAlerts, linkMissing } from '../shared/callAlerts';
import { displayTitle, minutesBetween } from '../shared/events';
import { profileAllows, reminderLead } from '../shared/meetingExtras';
import { oneLine } from '../shared/text';
import { type CalendarEvent } from '../shared/types';

import { uiLang } from './appActions';
import { runtime } from './appRuntime';
import { appWindows } from './appWindows';
import { decoratedEvents, eventOwner, eventTarget } from './calendarContext';
import { openMeeting } from './eventNotifications';
import { reminderAsToast } from './reminderWindow';
import { showToast } from './toasts';

const sent = new Map<string, number>();
let checking = false;

function allowed(event: CalendarEvent) {
    const { privacyMode, reminderMinutes } = runtime.service.settings;
    const prefs = runtime.extras.preferences(eventOwner(event));
    return (
        !privacyMode &&
        profileAllows(event, prefs) &&
        reminderLead(event, prefs, reminderMinutes) >= 0
    );
}

function notify(event: CalendarEvent, kind: CallAlert) {
    const ru = uiLang() === 'ru';
    const minutes = minutesBetween(new Date(), new Date(event.start));
    const missing = ru ? 'Нет ссылки на звонок' : 'No call link found';
    const transition = ru ? 'Пора перейти к следующей встрече' : 'Your next meeting is starting';
    const title = kind === 'missing' ? missing : transition;
    const body =
        (ru ? `Через ${minutes} мин · ` : `In ${minutes} min · `) +
        oneLine(displayTitle(event), 90);
    const open = () => openMeeting(event.id);
    const fallback = () => {
        const current = decoratedEvents().find((e) => e.id === event.id && e.start === event.start);
        if (current && allowed(current) && Date.parse(current.start) > Date.now())
            appWindows.reminderWindow.alert(current, kind);
    };
    if (!reminderAsToast(runtime.service.settings.reminderStyle)) return fallback();
    const shown = showToast(
        { title, body, buttons: [{ id: 'open', text: ru ? 'Открыть встречу' : 'View meeting' }] },
        { onClick: open, onAction: open, onFailed: fallback },
        { accountId: event.accountId },
    );
    if (!shown) fallback();
}

export async function checkCalls() {
    if (checking || runtime.service.settings.privacyMode) return;
    checking = true;
    try {
        const now = new Date();
        for (const [key, time] of sent) if (time <= now.getTime()) sent.delete(key);
        const alerts = callAlerts(decoratedEvents(), now).toSorted(
            (a, b) => Number(b.kind === 'switch') - Number(a.kind === 'switch'),
        );
        for (const { event, kind } of alerts) {
            const key = JSON.stringify([
                event.id,
                event.start,
                kind,
                kind === 'missing' ? event.changeKey : undefined,
            ]);
            if (sent.has(key) || !allowed(event)) continue;
            if (kind === 'missing') {
                // On failure leave time for other meetings to be checked before retrying.
                sent.set(key, now.getTime() + 60_000);
                const { calendar, id } = eventTarget(event.id);
                // Only one detail request per tick, never treat a network failure as an absent link.
                // eslint-disable-next-line no-await-in-loop -- Stop after the first missing-link check.
                const details = await calendar.details(id);
                const fresh = decoratedEvents().find(
                    (e) =>
                        e.id === event.id &&
                        e.start === event.start &&
                        e.changeKey === event.changeKey,
                );
                if (!fresh || !allowed(fresh) || Date.parse(fresh.start) <= Date.now()) return;
                if (linkMissing(fresh, details)) notify(fresh, kind);
            } else notify(event, kind);
            sent.set(key, Date.parse(event.start));
            if (kind === 'missing') return;
        }
    } catch {
        // A later poll can recheck the account and meeting after a failed lookup.
    } finally {
        checking = false;
    }
}
