import { version as appVersion } from '../../package.json';
import * as demo from '../main/demo';
import { initialDiagnostics, supportReport } from '../shared/diagnostics';
import { sameDay } from '../shared/events';
import { participantGroupAccount } from '../shared/participantGroups';
import {
    type CalendarSelection,
    type ConnectionDiagnostics,
    type OwaApi,
    type Snapshot,
} from '../shared/types';

import { demoSettings, demoSync, DESIGN_REVIEW_TITLE } from './browserDemoFixtures';

// In the embedded preview, leave the 11:00 gap for the upcoming review at any local time.
// The standalone demo keeps its fixed office hours.
function previewSchedule(events: Snapshot['events'], now: Date) {
    const quarter = Math.floor(now.getMinutes() / 15) * 15;
    const offset = (now.getHours() - 11) * 60 + quarter;
    return events.map((event) => {
        const start = new Date(event.start);
        if (event.isAllDay || event.title === DESIGN_REVIEW_TITLE || !sameDay(start, now))
            return event;
        // Keep the 45-minute review clear of the two meetings after it.
        const shift = (offset + (start.getHours() >= 12 ? 15 : 0)) * 60_000;
        return {
            ...event,
            start: new Date(start.getTime() + shift).toISOString(),
            end: new Date(Date.parse(event.end) + shift).toISOString(),
        };
    });
}

export function initialSnapshot(params: URLSearchParams): Snapshot {
    const settings = demoSettings(params);
    const fixtureEvents = demo.demoEvents();
    const updateQuery = params.get('update');
    const availableVersion =
        updateQuery === 'available' || updateQuery === 'install'
            ? appVersion.replace(/\d+$/, (patch) => String(Number(patch) + 1))
            : undefined;
    return {
        events:
            window.parent === window ? fixtureEvents : previewSchedule(fixtureEvents, new Date()),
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
    update: (id: string, action: Parameters<OwaApi['respond']>[1]) => void,
): Pick<OwaApi, 'respond' | 'replyToMeeting'> {
    return {
        respond: async (id, action) => update(id, action),
        replyToMeeting: async (input) => {
            if (params.get('cancel') === 'reply') return { status: 'cancelled' };
            if (params.get('error') === 'reply') throw new Error('Exchange: ErrorAccessDenied');
            update(input.eventId, input.action);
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
): Pick<
    OwaApi,
    | 'openCalendar'
    | 'getCalendarSelection'
    | 'onCalendarSelection'
    | 'openAvailability'
    | 'openStats'
> {
    let calendarSelection: CalendarSelection | null = null;
    const calendarListeners = new Set<(value: CalendarSelection) => void>();
    return {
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
