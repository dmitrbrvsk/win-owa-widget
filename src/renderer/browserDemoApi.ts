// Browser demo data is built only for development or the explicit browser-demo target.
import { version as appVersion } from '../../package.json';
import * as demo from '../main/demo';
import { initialDiagnostics, supportReport } from '../shared/diagnostics';
import { resolveLang } from '../shared/i18n';
import {
    decorateMeeting,
    DEFAULT_PREFERENCES,
    EMPTY_MEETING,
    type ExtraPreferences,
    mergeExtraPreferences,
    mergeMeetingExtras,
} from '../shared/meetingExtras';
import { deleteTemplate, type MeetingTemplate, saveTemplate } from '../shared/meetingTemplates';
import { participantGroupAccount, ParticipantGroupBook } from '../shared/participantGroups';
import { privateEvent } from '../shared/privacy';
import {
    type CalendarSelection,
    type ConnectionDiagnostics,
    type CreateMeetingPrefill,
    type OwaApi,
    type Snapshot,
} from '../shared/types';
import { updatePreferences } from '../shared/updateNotice';

import { mockAccountsApi } from './accountsMock';
import {
    createDemoFixtures,
    demoCreatePrefill,
    demoEditPrefill,
    demoHistory,
    demoMeetingChange,
    demoSettings,
    demoSync,
    demoTemplate,
} from './browserDemoFixtures';
import { mockReportsApi } from './browserDemoReports';
import { mockMcpApi } from './mcpMock';
import { connectPagesDemo, postPagesDemo } from './pagesDemoBridge';
import { mockScheduling } from './schedulingMock';
import { mockPlanningApi } from './planningMock';
import { mockShortcutsApi } from './shortcutsMock';

export function mockApi(): OwaApi {
    const params = new URLSearchParams(location.search);
    const settings = demoSettings(params);
    const fixtureEvents = demo.demoEvents();
    const availableVersion = params.get('update') === 'available' ? '1.11.2' : undefined;
    let snap: Snapshot = {
        events: fixtureEvents,
        sync: demoSync(params),
        settings,
        demo: true,
        version: appVersion,
        taskbarLight: false,
        logPath: String.raw`C:\Users\you\AppData\Roaming\OWA Widget\logs\owa-widget.log`,
        noteIds: [],
        participantGroups: { account: participantGroupAccount(settings.account), groups: [] },
        updateNotice: { enabled: updatePreferences().enabled, availableVersion },
        // `?hotkey=busy` rehearses a combination another program holds.
        hotkeyProblems: params.get('hotkey') === 'busy' ? ['create'] : [],
    };
    const lang = () => resolveLang(snap.settings.language);
    const {
        reviewEventId,
        reminderIds,
        text,
        displayEvent,
        extras,
        displayExtras,
        storeExtras,
        displayTemplates,
        detailsFor,
        storeMeetingChanges,
    } = createDemoFixtures(fixtureEvents, snap.participantGroups.account, lang);
    let calendarSelection: CalendarSelection | null = null;
    const calendarListeners = new Set<(value: CalendarSelection) => void>();
    const groups = new ParticipantGroupBook();
    const templates = new Map<string, MeetingTemplate[]>([
        [snap.participantGroups.account, [demoTemplate]],
    ]);
    const templateAccount = (account: string) => {
        if (snap.settings.privacyMode || account !== participantGroupAccount(snap.settings.account))
            throw new Error('Account changed or privacy mode is enabled');
        return account;
    };
    let prefill: CreateMeetingPrefill | null = null;
    const prefillListeners = new Set<(value: CreateMeetingPrefill) => void>();
    let diagnostic: ConnectionDiagnostics | undefined;
    const progress = new Set<(d: ConnectionDiagnostics) => void>();
    const view = (): Snapshot => ({
        ...snap,
        sync: snap.sync.error ? { ...snap.sync, error: text(snap.sync.error) } : snap.sync,
        events: snap.settings.privacyMode
            ? snap.events.map((e) => privateEvent(e, lang()))
            : snap.events.map((event) => {
                  const key = participantGroupAccount(snap.settings.account) + event.id;
                  const extra = extras.get(key);
                  return decorateMeeting(displayEvent(event), extra && displayExtras(key, extra));
              }),
        noteIds: snap.settings.privacyMode ? [] : snap.noteIds,
        participantGroups: {
            account: participantGroupAccount(snap.settings.account),
            groups: snap.settings.privacyMode
                ? []
                : groups.list(participantGroupAccount(snap.settings.account)),
        },
    });
    const notes = new Map<string, string>();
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
    const showDraft = (input?: CreateMeetingPrefill) => {
        prefill = input ?? null;
        for (const cb of prefillListeners) cb(prefill ?? {});
        location.hash = '#/create';
    };
    window.addEventListener('hashchange', emit);

    const api: OwaApi = {
        ...mockPlanningApi({
            snapshot: () => snap,
            accountCheck: templateAccount,
            notes,
            extrasFor: (account, id) =>
                displayExtras(account + id, extras.get(account + id) ?? EMPTY_MEETING),
            setEvents: (events) => {
                snap = { ...snap, events };
                emit();
            },
        }),
        ...mockAccountsApi,
        ...mockScheduling(() => snap, showDraft),
        getMeetingExtras: async (a, id) => {
            const key = templateAccount(a) + id;
            return displayExtras(key, extras.get(key) ?? EMPTY_MEETING);
        },
        saveMeetingExtras: async (a, id, m, base) => {
            const key = templateAccount(a) + id;
            const saved = mergeMeetingExtras(
                extras.get(key) ?? EMPTY_MEETING,
                storeExtras(key, base),
                storeExtras(key, m),
            );
            extras.set(key, saved);
            emit();
            return displayExtras(key, saved);
        },
        saveExtraPreferences: async (a, p) => {
            templateAccount(a);
            setExtraPreferences(p);
        },
        getExtraHistory: async (a) => {
            templateAccount(a);
            return demoHistory(new Date(), text);
        },
        hideMini: async () => {
            setExtraPreferences({ mini: false });
            location.hash = '#/popup';
        },
        ...mockMcpApi(),
        ...mockReportsApi(() => snap.settings.privacyMode, text),
        ...mockShortcutsApi(() => snap.events.map(displayEvent), text),
        getMeetingTemplates: async (account) =>
            displayTemplates(templates.get(templateAccount(account)) ?? []),
        saveMeetingTemplate: async (account, input) => {
            const key = templateAccount(account);
            const next = saveTemplate(templates.get(key) ?? [], input, () => crypto.randomUUID());
            templates.set(key, next);
            return displayTemplates(next);
        },
        deleteMeetingTemplate: async (account, id) => {
            const key = templateAccount(account);
            const next = deleteTemplate(templates.get(key) ?? [], id);
            templates.set(key, next);
            return displayTemplates(next);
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
            status: availableVersion ? 'available' : 'current',
            currentVersion: snap.version,
            latestVersion: availableVersion ?? snap.version,
        }),
        openUpdatePage: async () => {},
        setUpdateNotifications: async (enabled) => {
            snap = {
                ...snap,
                updateNotice: {
                    enabled,
                    availableVersion: enabled ? availableVersion : undefined,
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
                : detailsFor(snap.events.find((e) => e.id === id)!).attendees,
        getDetails: async (id) => detailsFor(snap.events.find((e) => e.id === id)!),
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
        setNote: async (id, note) => {
            if (note.trim()) notes.set(id, note);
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
        copyText: async (value) => navigator.clipboard?.writeText(value),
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
                message: text('Демо-режим: подключение не проверялось'),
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
        openEditMeeting: async (id, slot) => {
            const event = snap.events.find((e) => e.id === id && e.isOrganizer);
            if (event && !snap.settings.privacyMode) {
                showDraft({
                    ...demoEditPrefill(displayEvent(event), text),
                    ...slot,
                    body: detailsFor(event).bodyText,
                });
            }
        },
        editMeeting: async (input) => {
            const previous = snap.events.find((event) => event.id === input.id);
            const { events, result } = demoMeetingChange(
                snap.events,
                storeMeetingChanges(previous, input),
            );
            snap = { ...snap, events };
            emit();
            return result;
        },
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
        openStats: async () => {
            void (location.hash = '#/stats');
        },
        closeWindow: async () => postPagesDemo('close'),
        quit: async () => {},
        onReminder: () => () => {},
        getReminder: async () => ({
            events: snap.events
                .filter((event) => reminderIds.has(event.id))
                .slice(0, params.get('many') ? 2 : 1)
                .map(displayEvent),
        }),
        snoozeReminder: async () => {},
        onPopupShown: () => () => {},
        onOpenEvent: () => () => {},
        resizePopup: () => {},
        openCreateMeeting: async (input) => showDraft(input),
        // `?prefill=1` opens the form as if the availability grid had picked a slot; `?error=create` and `?cancel=1` rehearse the other outcomes.
        getCreatePrefill: async () => {
            if (prefill) return prefill;
            return demoCreatePrefill(params, text);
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
            return demo.demoPeople(q, text);
        },
        createMeeting: async (input) => {
            await new Promise<void>((r) => {
                setTimeout(r, 700);
            });
            if (params.get('error') === 'create')
                throw new Error(text('Exchange не принял адреса получателей. Проверьте их'));
            if (params.get('cancel')) return { status: 'cancelled' };
            const invited = input.requiredAttendees.length + input.optionalAttendees.length;
            return { status: 'created', invited };
        },
    };
    connectPagesDemo(api, reviewEventId);
    return api;
}
