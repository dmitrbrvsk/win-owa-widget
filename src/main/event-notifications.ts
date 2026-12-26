import { createHash } from 'node:crypto';

import { describeChanges, type EventChange } from '../shared/changes';
import { profileAllows } from '../shared/meeting-extras';
import { oneLine } from '../shared/text';
import { doneText, noteToast } from '../shared/toasts';
import { IPC } from '../shared/types';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { visibleEvents } from './app-snapshot';
import { appWindows } from './app-windows';
import { broadcast } from './broadcast';
import {
    calendarEvents,
    calendarRevision,
    decorateEvents,
    eventOwner,
    eventTarget,
} from './calendar-context';
import { changeCenter } from './change-center';
import { describeError, log } from './log';
import { showPopup } from './popup-window';
import { afterRendererReady } from './renderer-ready';
import { showToast, toastsSupported } from './toasts';
import { openChanges } from './window-ipc';

/** Brings the widget forward, on one meeting when it is known. */
export function openMeeting(eventId?: string) {
    showPopup();
    if (!eventId || !appWindows.popup) return;
    const win = appWindows.popup;
    const revision = calendarRevision();
    afterRendererReady(win.webContents, () => {
        if (
            win.isDestroyed() ||
            calendarRevision() !== revision ||
            runtime.service.settings.privacyMode
        )
            return;
        win.webContents.send(IPC.openEvent, eventId);
    });
}

export const toldChanges = new Set<string>();

let noteTimes: number[] = [];

/** Whatever a server sends, the person gets at most this many notifications an hour. */
const NOTES_PER_HOUR = 6;

/** Accept pressed on an invitation's notification: answers the server, then says how it went. */
async function acceptFromToast(eventId: string) {
    const text = doneText(uiLang());
    try {
        const { calendar, id } = eventTarget(eventId);
        await calendar.respond(id, 'accept');
        showToast({ title: text.accepted, body: '', buttons: [] }, {}, { silent: true });
    } catch (e) {
        log.warn(`accept from notification failed: ${describeError(e)}`);
        showToast(
            {
                title: text.failed,
                body: runtime.service.settings.privacyMode ? '' : oneLine(describeError(e), 160),
                buttons: [],
            },
            { onClick: () => openMeeting(eventId) },
        );
    }
}

function venueKey(c: EventChange) {
    return c.venue
        ? createHash('sha256')
              .update(JSON.stringify([c.event.joinUrl, c.event.location]))
              .digest('hex')
        : '';
}

export function notifyChanges(detected: EventChange[]) {
    if (!detected.length) return;
    const owner = eventOwner(detected[0].event);
    const preferences = runtime.extras.preferences(owner);
    const visible = decorateEvents(detected.map((c) => c.event));
    const allowed = (i: number) =>
        runtime.service.settings.notifyChanges && profileAllows(visible[i], preferences);
    runtime.extras.record(
        owner,
        detected.map((c, i) => ({
            key: [
                c.kind,
                runtime.accounts?.sourceId(c.event.id) ?? c.event.id,
                c.event.start,
                c.event.end,
                venueKey(c),
            ].join('|'),
            title: runtime.service.settings.privacyMode ? '' : c.event.title.slice(0, 500),
            at: new Date().toISOString(),
            kind: c.kind,
            status: allowed(i) ? 'detected' : 'suppressed',
        })),
    );
    const changes = detected.filter((_c, i) => allowed(i));
    if (!changes.length) return;
    let fallback: ((id?: string) => void) | undefined;
    if (!runtime.service.settings.privacyMode) {
        const stillPending = changeCenter.add(changes);
        broadcast();
        // Respect a deliberately minimized panel. Use a toast for this change if available.
        if (runtime.service.settings.changePanel) {
            const panel = appWindows.changesWin;
            if (!panel || panel.isDestroyed() || !panel.isMinimized() || !toastsSupported()) {
                openChanges(true);
                return;
            }
            fallback = (id) => {
                if (
                    panel === appWindows.changesWin &&
                    !panel.isDestroyed() &&
                    panel.isMinimized() &&
                    runtime.service.settings.changePanel &&
                    stillPending(calendarEvents(), id)
                ) {
                    openChanges(true);
                }
            };
        }
    }
    if (!toastsSupported()) return;
    if (toldChanges.size > 1000) toldChanges.clear();
    // A change is told once per run, even if the server flips a meeting back and forth.
    const fresh = changes.filter((c) => {
        const key = `${c.kind}|${c.event.id}|${c.event.start}|${c.event.end}|${venueKey(c)}`;
        if (toldChanges.has(key)) return false;
        toldChanges.add(key);
        return true;
    });
    if (fresh.length)
        log.info(
            `changes: ${fresh.length} new (${fresh.filter((c) => c.kind === 'moved').length} moved, ${fresh.filter((c) => c.kind === 'cancelled').length} cancelled, ${fresh.filter((c) => c.kind === 'invited').length} invited)`,
        );
    const now = Date.now();
    noteTimes = noteTimes.filter((t) => now - t < 3_600_000);
    for (const note of describeChanges(
        fresh.map((c) => ({
            ...c,
            event: visibleEvents([c.event])[0],
            was: c.was ? visibleEvents([c.was])[0] : undefined,
        })),
        new Date(),
        uiLang(),
    )) {
        if (noteTimes.length >= NOTES_PER_HOUR) break;
        noteTimes.push(now);
        const { eventId } = note;
        const shown = showToast(
            noteToast(note, uiLang()),
            {
                onFailed: () => fallback?.(eventId),
                onClick: () => openMeeting(eventId),
                onAction: (id) => {
                    if (id === 'accept' && eventId) void acceptFromToast(eventId);
                },
            },
            { accountId: fresh.find((change) => change.event.id === eventId)?.event.accountId },
        );
        if (!shown && fallback) {
            fallback(eventId);
            break;
        }
    }
}
