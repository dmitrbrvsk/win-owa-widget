import { type CallAlert, callAlerts, linkMissing } from '../shared/call-alerts';
import { displayTitle, minutesBetween } from '../shared/events';
import { profileAllows, reminderLead } from '../shared/meeting-extras';
import { oneLine } from '../shared/text';
import { type CalendarEvent } from '../shared/types';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { decoratedEvents, eventOwner, eventTarget } from './calendar-context';
import { openMeeting } from './event-notifications';
import { reminderAsToast } from './reminder-window';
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

function currentAlert(source: CalendarEvent, kind: CallAlert) {
    const current = callAlerts(decoratedEvents(), new Date()).find(
        ({ event, kind: next }) =>
            next === kind &&
            event.id === source.id &&
            event.start === source.start &&
            (kind === 'switch' || event.changeKey === source.changeKey),
    )?.event;
    return current && allowed(current) ? current : undefined;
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
        const current = currentAlert(event, kind);
        if (current) appWindows.reminderWindow.alert(current, kind);
    };
    if (!reminderAsToast(runtime.service.settings.reminderStyle)) return fallback();
    const shown = showToast(
        { title, body, buttons: [{ id: 'open', text: ru ? 'Открыть встречу' : 'View meeting' }] },
        { onClick: open, onAction: open, onFailed: fallback },
        {
            accountId: event.accountId,
            ...(runtime.service.settings.reminderSound === 'silent' && { silent: true }),
        },
    );
    if (!shown) fallback();
}

async function checkLink(event: CalendarEvent, key: string, version: string) {
    checking = true;
    try {
        // On failure leave time for other meetings to be checked before retrying.
        sent.set(version, Date.now() + 60_000);
        const { calendar, id } = eventTarget(event.id);
        const details = await calendar.details(id);
        const fresh = currentAlert(event, 'missing');
        if (!fresh) return;
        // Recheck changed descriptions only until the first warning for this occurrence.
        const missing = linkMissing(fresh, details);
        if (missing) notify(fresh, 'missing');
        sent.set(missing ? key : version, Date.parse(fresh.start));
    } catch {
        // A network failure does not prove that the link is missing.
    } finally {
        checking = false;
    }
}

export async function checkCalls() {
    if (runtime.service.settings.privacyMode) return;
    const now = new Date();
    for (const [key, time] of sent) if (time <= now.getTime()) sent.delete(key);
    const alerts = callAlerts(decoratedEvents(), now).toSorted(
        (a, b) => Number(b.kind === 'switch') - Number(a.kind === 'switch'),
    );
    for (const { event, kind } of alerts) {
        const key = JSON.stringify([event.id, event.start, kind]);
        if (sent.has(key) || !allowed(event)) continue;
        if (kind === 'switch') {
            notify(event, kind);
            sent.set(key, Date.parse(event.start));
        } else if (!checking) {
            const version = JSON.stringify([event.id, event.start, kind, event.changeKey]);
            // Only detail requests wait for one another. A transition never needs the network.
            if (!sent.has(version)) return checkLink(event, key, version);
        }
    }
}
