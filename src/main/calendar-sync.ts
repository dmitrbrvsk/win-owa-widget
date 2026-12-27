import { localCalendarRange } from '../shared/availability';
import { diffEvents } from '../shared/changes';
import { addDays } from '../shared/events';
import { participantGroupAccount } from '../shared/participant-groups';
import { type CalendarEvent } from '../shared/types';

import { OwaError } from './owa/http';
import { describeSyncError } from './calendar-connection';
import { type CalendarRuntime } from './calendar-runtime';
import { demoEvents } from './demo';
import { describeError, log } from './log';
import { saveEventCache } from './store';
import { syncCalendar } from './sync-calendar';

/**
 * Every sync, including one the person asked for, is skipped while the wrong-password latch is
 * set: a domain account locks out after a handful of failed logins, and "Обновить" (or a page
 * calling syncNow in a loop) must not be able to spend those attempts. The latch is cleared by
 * an account update with native retry consent. Cache and certificate operations never clear it.
 */
export function synchronize(
    runtime: CalendarRuntime,
    reason: 'auto' | 'manual' | 'popup' = 'manual',
): Promise<void> {
    if (runtime.inFlight) return runtime.inFlight;
    if (runtime.authLatched) return Promise.resolve();
    if (
        reason === 'popup' &&
        runtime.sync.lastSuccess &&
        Date.now() - Date.parse(runtime.sync.lastSuccess) < 60_000
    ) {
        return Promise.resolve();
    }
    if (!runtime.scheduler.allowSync()) return Promise.resolve();
    let failure: unknown;
    const task = doSync(runtime)
        .then((result) => {
            failure = result;
        })
        .finally(() => {
            if (runtime.inFlight !== task) return;
            runtime.inFlight = undefined;
            runtime.scheduler.complete(failure);
        });
    runtime.inFlight = task;
    return task;
}

async function doSync(runtime: CalendarRuntime) {
    if (runtime.demo) {
        runtime.events = runtime.demoCreated.length
            ? [...demoEvents(), ...runtime.demoCreated].toSorted((a, b) =>
                  a.start.localeCompare(b.start),
              )
            : demoEvents();
        runtime.events = runtime.events.filter((e) => !runtime.removedDuringSync.has(e.id));
        runtime.setSync({ phase: 'ok', lastSuccess: new Date().toISOString() });
        runtime.emit('synced');
        return;
    }
    if (!runtime.settings.account.serverUrl) {
        runtime.setSync({ phase: 'notConfigured' });
        return;
    }
    if (!runtime.client) runtime.rebuildClient();
    if (!runtime.client) return;

    const { generation } = runtime;
    runtime.removedDuringSync.clear();
    runtime.answersDuringSync.clear();
    // The cached list does not say when it was loaded: after a restart, assume a long weekend ago.
    const hasBaseline = !!runtime.sync.lastSuccess || runtime.events.length > 0;
    const previousSuccess = runtime.sync.lastSuccess ?? addDays(new Date(), -3);
    runtime.setSync({ ...runtime.sync, phase: 'syncing' });
    let events: CalendarEvent[];
    try {
        events = await runtime.request(syncCalendar);
    } catch (e) {
        if (generation !== runtime.generation) return;
        runtime.untrusted = e instanceof OwaError ? e.cert : undefined;
        log.warn(`sync: failed: ${describeError(e)}`);
        runtime.setSync({
            phase: 'error',
            lastSuccess: runtime.sync.lastSuccess,
            ...describeSyncError(e),
        });
        return e;
    }
    if (generation !== runtime.generation || runtime.authLatched) return;

    runtime.untrusted = undefined;
    const before = runtime.events;
    runtime.events = events
        .filter((event) => !runtime.removedDuringSync.has(event.id))
        .map((event) => {
            const responseType = runtime.answersDuringSync.get(event.id);
            return responseType ? { ...event, responseType } : event;
        })
        .toSorted((a, b) => a.start.localeCompare(b.start));
    let cacheWriteFailed = false;
    try {
        const owner = participantGroupAccount(runtime.settings.account);
        if (runtime.profile) runtime.profile.saveCache(runtime.events, owner);
        else saveEventCache(runtime.events, owner);
    } catch (e) {
        cacheWriteFailed = true;
        log.warn(`cache: could not save the synced calendar: ${describeError(e)}`);
    }
    log.info(`sync: ok, ${events.length} events`);
    runtime.setSync({ phase: 'ok', lastSuccess: new Date().toISOString() }, cacheWriteFailed);
    runtime.emit('synced');
    // What moved, was cancelled or newly arrived since the list the widget showed a moment ago.
    const changes = diffEvents(
        before,
        runtime.events,
        new Date(),
        localCalendarRange(new Date(previousSuccess)).end,
        hasBaseline,
    );
    if (changes.length) runtime.emit('changes', changes);
}
