import { net } from 'electron';

import { accountOwner } from '../shared/account-owner';
import { type CalendarEvent } from '../shared/types';
import { parseId } from '../shared/validate';

import { DEMO } from './app-environment';
import { runtime } from './app-runtime';
import { windowAccounts } from './app-windows';
import { CalendarAccounts } from './calendar-accounts';
import { CalendarService } from './calendar-service';

export function initializeCalendarRuntime() {
    runtime.accounts = DEMO ? undefined : new CalendarAccounts(() => net.isOnline());
    runtime.service = runtime.accounts?.empty ?? new CalendarService(DEMO, () => net.isOnline());
    return runtime.accounts ?? runtime.service;
}

export function calendarFor(sender?: Electron.WebContents) {
    if (!runtime.accounts) return runtime.service;
    const selected = sender && windowAccounts.get(sender);
    return selected ? runtime.accounts.calendar(selected.id) : runtime.accounts.primary;
}

export function calendarContext(sender: Electron.WebContents, source?: unknown) {
    const calendar = calendarFor(sender);
    const selected = windowAccounts.get(sender);
    const revision = calendar.accountRevision;
    if (
        runtime.accounts &&
        source !== undefined &&
        source !== (selected?.id ?? runtime.accounts.primaryId)
    )
        throw new Error('Аккаунт изменился: повторите действие');
    const checkSelection = () => {
        if (windowAccounts.get(sender) !== selected || calendarFor(sender) !== calendar)
            throw new Error('Аккаунт изменился: повторите действие');
    };
    const check = () => {
        checkSelection();
        if (calendar.accountRevision !== revision)
            throw new Error('Аккаунт изменился: повторите действие');
    };
    return { calendar, check, checkSelection, id: selected?.id ?? runtime.accounts?.primaryId };
}

export function eventTarget(id: unknown) {
    const local = parseId(id);
    return runtime.accounts
        ? runtime.accounts.target(local)
        : { calendar: runtime.service, id: local };
}

export function calendarEvents() {
    return runtime.accounts?.events ?? runtime.service.events;
}

export function calendarRevision() {
    return runtime.accounts?.revision ?? runtime.service.accountRevision;
}

export function syncCalendars(reason: 'manual' | 'auto' | 'popup') {
    return runtime.accounts ? runtime.accounts.syncNow(reason) : runtime.service.syncNow(reason);
}

export const extrasOwner = (calendar = calendarFor()) => accountOwner(calendar.settings.account);

export function eventOwner(event: CalendarEvent) {
    const id = event.accountId;
    return extrasOwner(
        id && runtime.accounts?.has(id) ? runtime.accounts.calendar(id) : calendarFor(),
    );
}

export function groupEvents<K>(events: CalendarEvent[], key: (event: CalendarEvent) => K) {
    const groups = new Map<K, CalendarEvent[]>();
    for (const event of events) {
        const id = key(event);
        const group = groups.get(id);
        if (group) group.push(event);
        else groups.set(id, [event]);
    }
    return groups;
}

export function decorateEvents(events: CalendarEvent[]) {
    if (!runtime.extras) return events;
    const registry = runtime.accounts;
    if (!registry) return runtime.extras.decorate(extrasOwner(), events);
    const decorated = new Map<string, CalendarEvent>();
    for (const [id, list] of groupEvents(events, (event) => event.accountId)) {
        if (!id || !registry.has(id)) continue;
        const owner = extrasOwner(registry.calendar(id));
        for (const event of runtime.extras.decorate(
            owner,
            list,
            (e) => registry.sourceId(e.id) ?? e.id,
        ))
            decorated.set(event.id, event);
    }
    return events.map((event) => decorated.get(event.id) ?? event);
}

export const decoratedEvents = () => decorateEvents(calendarEvents());
