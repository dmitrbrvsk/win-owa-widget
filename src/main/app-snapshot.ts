import { app } from 'electron';

import { linksInText, safeUrl } from '../shared/meeting-url';
import { privateEvent } from '../shared/privacy';
import { SnapshotPublisher, snapshotScope } from '../shared/snapshot-transport';
import { type SnapshotState } from '../shared/snapshot-types';
import { type CalendarEvent } from '../shared/types';

import { uiLang } from './app-actions';
import { DEMO } from './app-environment';
import { runtime } from './app-runtime';
import { windowAccounts } from './app-windows';
import {
    calendarEvents,
    calendarFor,
    calendarRevision,
    decorateEvents,
    extrasOwner,
} from './calendar-context';
import { changeCenter } from './change-center';
import { logPath } from './log';

/**
 * Only a link the main process itself handed to a window is ever opened in the browser: the join
 * link of a meeting and the links inside the location and the description it served. A window that
 * has been taken over therefore cannot use `owa:openUrl` as a way out for what it has read — the
 * browser would otherwise carry the calendar, the server address and the user name to any site.
 */
export const openableLinks = new Set<string>();

const MAX_OPENABLE_LINKS = 5000;

let linkedEvents: CalendarEvent[] | undefined;
export function clearOpenableLinks() {
    openableLinks.clear();
    linkedEvents = undefined;
}

export function allowLink(url: string | undefined | null) {
    const safe = safeUrl(url ?? undefined);
    if (!safe) return;
    if (openableLinks.size >= MAX_OPENABLE_LINKS) openableLinks.clear();
    openableLinks.add(safe);
}

/** The links of the meetings as the windows see them now; recomputed only when the list changes. */
function refreshOpenableLinks() {
    if (calendarEvents() === linkedEvents) return;
    linkedEvents = calendarEvents();
    for (const e of linkedEvents) {
        allowLink(e.joinUrl);
        if (e.location) for (const u of linksInText(e.location)) allowLink(u);
    }
}

export function visibleEvents(events: CalendarEvent[]): CalendarEvent[] {
    if (runtime.service.settings.privacyMode) return events.map((e) => privateEvent(e, uiLang()));
    return decorateEvents(events);
}

function snapshotState(): SnapshotState {
    refreshOpenableLinks();
    const calendar = calendarFor();
    const { sync, accountId } = runtime.accounts?.syncState ?? { sync: runtime.service.sync };
    return {
        accounts: runtime.accounts?.summaries(runtime.service.settings.privacyMode),
        primaryAccountId: runtime.accounts?.primaryId,
        selectedAccountId: runtime.accounts?.primaryId,
        syncAccountId: accountId,
        sync: runtime.service.settings.privacyMode
            ? {
                  phase: sync.phase,
                  lastSuccess: sync.lastSuccess,
                  errorKind: sync.errorKind,
                  cacheWriteFailed: sync.cacheWriteFailed,
              }
            : sync,
        settings: runtime.service.settings.privacyMode
            ? runtime.service.settings
            : calendar.settings,
        demo: DEMO,
        version: app.getVersion(),
        taskbarLight: runtime.taskbarLight,
        logPath: logPath(),
        ...(runtime.service.settings.privacyMode
            ? { calendarChanges: [], hiddenCalendarChanges: 0 }
            : changeCenter.list(calendarEvents(), new Date())),
        noteIds: runtime.service.settings.privacyMode
            ? []
            : (runtime.accounts?.noteIds() ?? runtime.service.noteIds()),
        hasUnassignedNotes: runtime.service.hasUnassignedNotes(),
        mailUnread: runtime.service.settings.privacyMode ? 0 : runtime.mailWatch?.unread(),
        accountRecovery: calendar.accountRecovery,
        participantGroups: runtime.service.settings.privacyMode
            ? { account: 'private', groups: [] }
            : calendar.participantGroupState(),
        hotkeyProblems: runtime.hotkeys.problems,
        extraPreferences: runtime.service.settings.privacyMode
            ? undefined
            : runtime.extras?.preferences(extrasOwner()),
        extrasStorage: runtime.service.settings.privacyMode
            ? undefined
            : runtime.extras?.storageStatus(extrasOwner()),
        updateNotice: runtime.appUpdates?.state(),
    };
}

export function snapshotFor<T extends SnapshotState>(message: T, sender?: Electron.WebContents): T {
    const selected = sender && windowAccounts.get(sender);
    if (!runtime.accounts || !selected || !runtime.accounts.has(selected.id)) return message;
    if (message.settings.privacyMode) return { ...message, selectedAccountId: selected.id };
    const calendar = runtime.accounts.calendar(selected.id);
    return {
        ...message,
        selectedAccountId: selected.id,
        syncAccountId: selected.id,
        settings: calendar.settings,
        sync: calendar.sync,
        accountRecovery: calendar.accountRecovery,
        participantGroups: calendar.participantGroupState(),
        extraPreferences: runtime.extras?.preferences(extrasOwner(calendar)),
        extrasStorage: runtime.extras?.storageStatus(extrasOwner(calendar)),
    };
}

const snapshotPublisher = new SnapshotPublisher();

function snapshotSource() {
    return {
        state: snapshotState(),
        events: calendarEvents(),
        scope: `${snapshotScope(calendarRevision(), runtime.service.settings, uiLang())}:${
            runtime.extras?.revision ?? 0
        }`,
        project: () => visibleEvents(calendarEvents()),
    };
}

export function snapshot(sender?: Electron.WebContents) {
    return snapshotFor(snapshotPublisher.capture(snapshotSource(), true), sender);
}

export function snapshotUpdate() {
    return snapshotPublisher.capture(snapshotSource());
}
