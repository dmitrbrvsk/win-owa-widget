import { version as appVersion } from '../../package.json';
import * as demo from '../main/demo';
import { initialDiagnostics, supportReport } from '../shared/diagnostics';
import { participantGroupAccount } from '../shared/participant-groups';
import {
    type CalendarSelection,
    type ConnectionDiagnostics,
    type OwaApi,
    type Snapshot,
} from '../shared/types';

import { demoSettings, demoSync } from './browser-demo-fixtures';

export const navigateDemo = (hash: string) => {
    void (location.hash = hash);
};

export function initialSnapshot(params: URLSearchParams): Snapshot {
    const settings = demoSettings(params);
    const fixtureEvents = demo.demoEvents();
    const updateQuery = params.get('update');
    const availableVersion =
        updateQuery === 'available' || updateQuery === 'install'
            ? appVersion.replace(/\d+$/, (patch) => String(Number(patch) + 1))
            : undefined;
    return {
        events: fixtureEvents,
        sync: demoSync(params),
        settings,
        demo: true,
        version: appVersion,
        taskbarLight: false,
        logPath: String.raw`C:\Users\you\AppData\Roaming\OWA Widget\logs\owa-widget.log`,
        noteIds: [],
        participantGroups: { account: participantGroupAccount(settings.account), groups: [] },
        updateNotice: {
            enabled: !!availableVersion,
            availableVersion,
            canInstall: updateQuery === 'install',
        },
        // `?hotkey=busy` rehearses a combination another program holds.
        hotkeyProblems: params.get('hotkey') === 'busy' ? ['create'] : [],
    };
}

export function demoResponses(
    params: URLSearchParams,
    update: (id: string, action: Parameters<OwaApi['respond']>[1], series?: boolean) => void,
): Pick<OwaApi, 'respond' | 'replyToMeeting'> {
    return {
        respond: async (id, action, options) => update(id, action, options?.series),
        replyToMeeting: async (input) => {
            if (params.get('cancel') === 'reply') return { status: 'cancelled' };
            if (params.get('error') === 'reply') throw new Error('Exchange: ErrorAccessDenied');
            update(input.eventId, input.action, input.series);
            return { status: 'replied', invited: 1 };
        },
    };
}

export function demoConnection(
    snapshot: () => Snapshot,
    text: (label: string) => string,
): Pick<
    OwaApi,
    | 'onConnectionProgress'
    | 'testConnection'
    | 'getSupportReport'
    | 'trustCertificate'
    | 'forgetCertificate'
    | 'clearCache'
    | 'openLog'
> {
    let diagnostic: ConnectionDiagnostics | undefined;
    const progress = new Set<(d: ConnectionDiagnostics) => void>();
    return {
        onConnectionProgress: (cb) => {
            progress.add(cb);
            return () => {
                progress.delete(cb);
            };
        },
        getSupportReport: async () =>
            supportReport(
                snapshot().version,
                'browser',
                'browser',
                true,
                snapshot().sync,
                diagnostic,
            ),
        testConnection: async () => {
            diagnostic = initialDiagnostics();
            for (const stage of Object.keys(diagnostic.stages) as Array<
                keyof ConnectionDiagnostics['stages']
            >)
                diagnostic.stages[stage] = 'skipped';
            for (const cb of progress) cb(diagnostic);
            return {
                ok: true,
                message: text('Демо-режим: подключение не проверялось'),
                diagnostics: diagnostic,
            };
        },
        trustCertificate: async () => {},
        forgetCertificate: async () => {},
        clearCache: async () => {},
        openLog: async () => {},
    };
}

export function demoCalendar(
    go: (hash: string) => void,
    state: () => Snapshot,
    emit: () => void,
): Pick<
    OwaApi,
    | 'openChanges'
    | 'dismissChanges'
    | 'openCalendar'
    | 'getCalendarSelection'
    | 'onCalendarSelection'
    | 'openAvailability'
    | 'openStats'
> {
    let calendarSelection: CalendarSelection | null = null;
    const calendarListeners = new Set<(value: CalendarSelection) => void>();
    return {
        openChanges: async () => go('#/changes'),
        dismissChanges: async (tokens) => {
            state().calendarChanges = state().calendarChanges?.filter(
                (e) => !tokens.includes(e.token),
            );
            emit();
        },
        openAvailability: async () => go('#/availability'),
        openCalendar: async (selection) => {
            calendarSelection = selection ?? null;
            if (selection) for (const cb of calendarListeners) cb(selection);
            location.hash = '#/calendar';
        },
        getCalendarSelection: async () => calendarSelection,
        onCalendarSelection: (cb) => {
            calendarListeners.add(cb);
            return () => {
                calendarListeners.delete(cb);
            };
        },
        openStats: async () => go('#/stats'),
    };
}

export function demoDelete(snap: Snapshot, id: string, all: boolean, lang: string) {
    const target = snap.events.find((e) => e.id === id);
    if (
        !target?.isCancelled ||
        // eslint-disable-next-line no-alert -- The web demo has no native Windows confirmation dialog.
        !window.confirm(
            lang === 'ru' ? 'Удалить отмененные встречи?' : 'Remove cancelled meetings?',
        )
    )
        return null;
    const events = snap.events.filter(
        (e) => !e.isCancelled || e.accountId !== target.accountId || (!all && e.id !== id),
    );
    const removed = snap.events.length - events.length;
    return { events, removed };
}

export const demoFiles = async (
    snap: Snapshot,
    ...[id, action, fileId]: Parameters<OwaApi['meetingFiles']>
) => {
    if (snap.events.every((e) => e.id !== id || !e.hasAttachments) || snap.settings.privacyMode)
        throw new Error('Attachment unavailable');
    const files = demo.demoAttachments.filter((file) => action === 'all' || file.id === fileId);
    if (!files.length) throw new Error('Attachment unavailable');
    if (action === 'preview') return { text: files[0].text };
    for (const file of files) {
        const link = document.createElement('a');
        link.download = file.name;
        link.href = `data:${file.contentType};charset=utf-8,${encodeURIComponent(file.text)}`;
        link.click();
    }
    return { saved: files.length };
};
