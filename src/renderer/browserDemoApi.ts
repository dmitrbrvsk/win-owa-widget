// Browser demo data is built only for development or the explicit browser-demo target.
import { version as appVersion } from '../../package.json';
import * as demo from '../main/demo';
import { initialDiagnostics, supportReport } from '../shared/diagnostics';
import { DEFAULT_HOTKEYS } from '../shared/hotkeys';
import {
    decorateMeeting,
    DEFAULT_PREFERENCES,
    EMPTY_MEETING,
    type ExtraPreferences,
    type MeetingExtras,
    mergeExtraPreferences,
    mergeMeetingExtras,
} from '../shared/meetingExtras';
import { deleteTemplate, type MeetingTemplate, saveTemplate } from '../shared/meetingTemplates';
import { participantGroupAccount, ParticipantGroupBook } from '../shared/participantGroups';
import { privateEvent } from '../shared/privacy';
import { statsCsv } from '../shared/statsCsv';
import {
    type AppSettings,
    type CalendarSelection,
    type ConnectionDiagnostics,
    type CreateMeetingPrefill,
    type OwaApi,
    type Snapshot,
} from '../shared/types';

import { mockMcpApi } from './mcpMock';
import { mockShortcutsApi } from './shortcutsMock';

export function mockApi(): OwaApi {
    const params = new URLSearchParams(location.search);
    const settings: AppSettings = {
        account: {
            serverUrl: 'mail.example.ru',
            useWindowsAuth: true,
            username: '',
            hasPassword: false,
        },
        syncIntervalMinutes: 5,
        reminderMinutes: 1,
        workdayStartHour: 8,
        workdayEndHour: 20,
        notifyChanges: true,
        reminderStyle: 'auto',
        launchAtLogin: true,
        theme: (params.get('theme') as AppSettings['theme']) ?? 'system',
        language: (params.get('lang') as AppSettings['language']) ?? 'ru',
        popupSize: 'regular',
        welcomeDone: true,
        privacyMode: false,
        hotkeys: { ...DEFAULT_HOTKEYS },
        showFreeTime: params.get('free') !== 'off',
    };
    let snap: Snapshot = {
        events: demo.demoEvents(),
        sync: { phase: 'ok', lastSuccess: new Date().toISOString() },
        settings,
        demo: true,
        version: appVersion,
        taskbarLight: false,
        logPath: String.raw`C:\Users\you\AppData\Roaming\OWA Widget\logs\owa-widget.log`,
        noteIds: [],
        participantGroups: { account: participantGroupAccount(settings.account), groups: [] },
        updateNotice: { enabled: false },
        // `?hotkey=busy` rehearses a combination another program holds.
        hotkeyProblems: params.get('hotkey') === 'busy' ? ['create'] : [],
    };
    let calendarSelection: CalendarSelection | null = null;
    const calendarListeners = new Set<(value: CalendarSelection) => void>();
    const groups = new ParticipantGroupBook();
    const templates = new Map<string, MeetingTemplate[]>();
    const templateAccount = (account: string) => {
        if (snap.settings.privacyMode || account !== participantGroupAccount(snap.settings.account))
            throw new Error('Account changed or privacy mode is enabled');
        return account;
    };
    const extras = new Map<string, MeetingExtras>();
    let prefill: CreateMeetingPrefill | null = null;
    const prefillListeners = new Set<(value: CreateMeetingPrefill) => void>();
    let diagnostic: ConnectionDiagnostics | undefined;
    const progress = new Set<(d: ConnectionDiagnostics) => void>();
    const view = (): Snapshot => ({
        ...snap,
        events: snap.settings.privacyMode
            ? snap.events.map((e) => privateEvent(e, snap.settings.language === 'en' ? 'en' : 'ru'))
            : snap.events.map((e) =>
                  decorateMeeting(
                      e,
                      extras.get(participantGroupAccount(snap.settings.account) + e.id),
                  ),
              ),
        noteIds: snap.settings.privacyMode ? [] : snap.noteIds,
        participantGroups: {
            account: participantGroupAccount(snap.settings.account),
            groups: snap.settings.privacyMode
                ? []
                : groups.list(participantGroupAccount(snap.settings.account)),
        },
    });
    const notes = new Map<string, string>();
    if (params.get('error') === 'network')
        snap.sync = {
            phase: 'error',
            error: 'Сервер недоступен — возможно, выключен VPN',
            errorKind: 'network',
            lastSuccess: new Date(Date.now() - 42 * 60_000).toISOString(),
        };
    const listeners = new Set<(s: Snapshot) => void>();
    const emit = () => {
        for (const l of listeners) l(view());
    };
    const setExtraPreferences = (patch: Partial<ExtraPreferences>) => {
        const extraPreferences = mergeExtraPreferences(
            snap.extraPreferences ?? DEFAULT_PREFERENCES,
            patch,
        );
        snap = { ...snap, extraPreferences };
        emit();
    };
    window.addEventListener('hashchange', emit);
    return {
        getMeetingExtras: async (a, id) => extras.get(templateAccount(a) + id) ?? EMPTY_MEETING,
        saveMeetingExtras: async (a, id, m, base) => {
            const key = templateAccount(a) + id;
            const saved = mergeMeetingExtras(extras.get(key) ?? EMPTY_MEETING, base, m);
            extras.set(key, saved);
            emit();
            return saved;
        },
        saveExtraPreferences: async (a, p) => {
            templateAccount(a);
            setExtraPreferences(p);
        },
        getExtraHistory: async (a) => {
            templateAccount(a);
            return [];
        },
        hideMini: async () => setExtraPreferences({ mini: false }),
        ...mockMcpApi(),
        ...mockShortcutsApi(() => snap.events),
        getMeetingTemplates: async (account) => templates.get(templateAccount(account)) ?? [],
        saveMeetingTemplate: async (account, input) => {
            const key = templateAccount(account);
            const next = saveTemplate(templates.get(key) ?? [], input, () => crypto.randomUUID());
            templates.set(key, next);
            return next;
        },
        deleteMeetingTemplate: async (account, id) => {
            const key = templateAccount(account);
            const next = deleteTemplate(templates.get(key) ?? [], id);
            templates.set(key, next);
            return next;
        },
        onPaletteRequested: () => () => {},
        recoverAccountData: async () => {},
        getSnapshot: async () => view(),
        setPrivacyMode: async (enabled) => {
            snap = { ...snap, settings: { ...snap.settings, privacyMode: enabled } };
            emit();
        },
        saveParticipantGroup: async (account, input) => {
            const group = groups.save(account, input, () => crypto.randomUUID());
            emit();
            return group;
        },
        deleteParticipantGroup: async (account, id) => {
            groups.remove(account, id);
            emit();
        },
        onConnectionProgress: (cb) => {
            progress.add(cb);
            return () => {
                progress.delete(cb);
            };
        },
        getSupportReport: async () =>
            supportReport(snap.version, 'browser', 'browser', true, snap.sync, diagnostic),
        checkForUpdates: async () => ({
            status: params.get('update') === 'available' ? 'available' : 'current',
            currentVersion: snap.version,
            latestVersion: params.get('update') === 'available' ? '1.7.0' : snap.version,
        }),
        openUpdatePage: async () => {},
        setUpdateNotifications: async (enabled) => {
            snap = {
                ...snap,
                updateNotice: {
                    enabled,
                    availableVersion:
                        enabled && params.get('update') === 'available' ? '1.7.0' : undefined,
                },
            };
            emit();
        },
        deferUpdate: async (version) => {
            if (snap.updateNotice?.availableVersion === version) {
                snap = { ...snap, updateNotice: { enabled: snap.updateNotice.enabled } };
                emit();
            }
        },
        onSnapshot: (cb) => {
            listeners.add(cb);
            return () => {
                listeners.delete(cb);
            };
        },
        syncNow: async () => {
            snap = { ...snap, sync: { phase: 'ok', lastSuccess: new Date().toISOString() } };
            emit();
        },
        getAttendeesForSearch: async (id) =>
            snap.settings.privacyMode
                ? []
                : demo.demoDetails(snap.events.find((e) => e.id === id)!).attendees,
        getDetails: async (id) => demo.demoDetails(snap.events.find((e) => e.id === id)!),
        respond: async (id, action) => {
            snap = {
                ...snap,
                events: snap.events.map((e) =>
                    e.id === id
                        ? {
                              ...e,
                              responseType:
                                  action === 'accept'
                                      ? 'accepted'
                                      : action === 'tentative'
                                        ? 'tentative'
                                        : 'declined',
                          }
                        : e,
                ),
            };
            emit();
        },
        // `?error=reply` and `?cancel=reply` rehearse the other outcomes of an answer with words.
        replyToMeeting: async (input) => {
            if (params.get('cancel') === 'reply') return { status: 'cancelled' };
            if (params.get('error') === 'reply') throw new Error('Exchange: ErrorAccessDenied');
            snap = {
                ...snap,
                events: snap.events.map((e) =>
                    e.id === input.eventId
                        ? {
                              ...e,
                              responseType:
                                  input.action === 'accept'
                                      ? 'accepted'
                                      : input.action === 'tentative'
                                        ? 'tentative'
                                        : 'declined',
                          }
                        : e,
                ),
            };
            emit();
            return { status: 'replied', invited: 1 };
        },
        getNote: async (id) => notes.get(id) ?? '',
        setNote: async (id, text) => {
            if (text.trim()) notes.set(id, text);
            else notes.delete(id);
            snap = { ...snap, noteIds: [...notes.keys()] };
            emit();
        },
        clearNotes: async () => {
            const n = notes.size;
            notes.clear();
            snap = { ...snap, noteIds: [] };
            emit();
            return n;
        },
        openUrl: async (url) => {
            void window.open(url, '_blank');
        },
        copyText: async (text) => navigator.clipboard?.writeText(text),
        // The native menu exists only in the app; the browser mock has none.
        meetingMenu: async () => {},
        saveSettings: async (u) => {
            snap = { ...snap, settings: u.settings };
            emit();
            return { passwordRemoved: false };
        },
        testConnection: async () => {
            diagnostic = initialDiagnostics();
            for (const stage of Object.keys(diagnostic.stages) as Array<
                keyof ConnectionDiagnostics['stages']
            >)
                diagnostic.stages[stage] = 'skipped';
            for (const cb of progress) cb(diagnostic);
            return {
                ok: true,
                message: 'Демо-режим: подключение не проверялось',
                diagnostics: diagnostic,
            };
        },
        trustCertificate: async () => {},
        forgetCertificate: async () => {},
        clearCache: async () => {},
        openLog: async () => {},
        openSettings: async () => {
            void (location.hash = '#/settings');
        },
        openEditMeeting: async () => {
            void (location.hash = '#/create');
        },
        editMeeting: async (input) => ({
            status: 'updated',
            invited: input.requiredAttendees.length + input.optionalAttendees.length,
        }),
        cancelMeeting: async () => ({ status: 'cancelledMeeting', invited: 2 }),
        openWelcome: async () => {
            void (location.hash = '#/welcome');
        },
        finishWelcome: async (openSettings) => {
            void (location.hash = openSettings ? '#/settings' : '#/popup');
        },
        openAvailability: async () => {
            void (location.hash = '#/availability');
        },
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
        getAvailability: async (r) => {
            if (snap.settings.privacyMode)
                throw new Error('Availability unavailable in privacy mode');
            return demo.demoAvailability(r);
        },
        openStats: async () => {
            void (location.hash = '#/stats');
        },
        getStatsEvents: async (r) => {
            if (snap.settings.privacyMode)
                throw new Error('Statistics unavailable in privacy mode');
            return demo.demoStatsEvents(r);
        },
        exportMeetingStats: async (days) => {
            if (snap.settings.privacyMode) return false;
            const url = URL.createObjectURL(
                new Blob([statsCsv(days)], { type: 'text/csv;charset=utf-8' }),
            );
            const link = document.createElement('a');
            link.href = url;
            link.download = 'owa-meeting-insights.csv';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            return true;
        },
        closeWindow: async () => {},
        quit: async () => {},
        onReminder: () => () => {},
        getReminder: async () => ({
            events: snap.events
                .filter((e) => e.title.startsWith('Дизайн') || e.title.startsWith('Синк'))
                .slice(0, params.get('many') ? 2 : 1),
        }),
        snoozeReminder: async () => {},
        onPopupShown: () => () => {},
        onOpenEvent: () => () => {},
        resizePopup: () => {},
        openCreateMeeting: async (input) => {
            prefill = input ?? null;
            for (const cb of prefillListeners) cb(prefill ?? {});
            location.hash = '#/create';
        },
        // `?prefill=1` opens the form as if the availability grid had picked a slot; `?error=create` and `?cancel=1` rehearse the other outcomes.
        getCreatePrefill: async () => {
            if (prefill) return prefill;
            if (!params.get('prefill')) return null;
            const start = new Date();
            start.setDate(start.getDate() + 1);
            start.setHours(14, 0, 0, 0);
            return {
                start: start.toISOString(),
                end: new Date(start.getTime() + 45 * 60_000).toISOString(),
                attendees: ['i.ivanov@example.com', 'm.sokolova@example.com'],
                title: 'Синк по релизу',
            };
        },
        onCreatePrefill: (cb) => {
            prefillListeners.add(cb);
            return () => {
                prefillListeners.delete(cb);
            };
        },
        resolvePeople: async (q) => {
            await new Promise<void>((r) => {
                setTimeout(r, 150);
            });
            return demo.demoPeople(q);
        },
        createMeeting: async (input) => {
            await new Promise<void>((r) => {
                setTimeout(r, 700);
            });
            if (params.get('error') === 'create')
                throw new Error('Exchange не принял адреса получателей. Проверьте их');
            if (params.get('cancel')) return { status: 'cancelled' };
            const invited = input.requiredAttendees.length + input.optionalAttendees.length;
            return { status: 'created', invited };
        },
    };
}
