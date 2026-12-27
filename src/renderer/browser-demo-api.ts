// Browser demo data is built only for development or the explicit browser-demo target.
import { editableAgenda } from '../shared/agenda';
import { applyResponse } from '../shared/events';
import { resolveLang } from '../shared/i18n';
import {
    decorateMeeting,
    DEFAULT_PREFERENCES,
    EMPTY_MEETING,
    type ExtraPreferences,
    mergeExtraPreferences,
    mergeMeetingExtras,
} from '../shared/meeting-extras';
import { deleteTemplate, type MeetingTemplate, saveTemplate } from '../shared/meeting-templates';
import { participantGroupAccount, ParticipantGroupBook } from '../shared/participant-groups';
import { privateEvent } from '../shared/privacy';
import { type OwaApi, type Snapshot } from '../shared/types';

import { mockAccountsApi } from './accounts-mock';
import { demoCreate } from './browser-demo-create';
import {
    createDemoFixtures,
    demoEditPrefill,
    demoHistory,
    demoMeetingChange,
    demoTemplate,
} from './browser-demo-fixtures';
import { mockReportsApi } from './browser-demo-reports';
import {
    demoCalendar,
    demoConnection,
    demoDelete,
    demoFiles,
    demoResponses,
    initialSnapshot,
    navigateDemo as go,
} from './browser-demo-state';
import { demoOutbox } from './demo-outbox';
import { demoUnread, mailMock } from './mail-mock';
import { mockMcpApi } from './mcp-mock';
import { connectPagesDemo, postPagesDemo } from './pages-demo-bridge';
import { mockPlanningApi } from './planning-mock';
import { mockScheduling } from './scheduling-mock';
import { mockShortcutsApi } from './shortcuts-mock';
import { mockUpdatesApi } from './updates-mock';
import { mockWelcome } from './welcome-mock';
import { workdayMock } from './workday-mock';

export function mockApi(): OwaApi {
    const params = new URLSearchParams(location.search);
    let snap = initialSnapshot(params);
    const owner = () => participantGroupAccount(snap.settings.account);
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
    } = createDemoFixtures(snap.events, snap.participantGroups.account, lang);

    const preferences = new Map<string, ExtraPreferences>();
    const groups = new ParticipantGroupBook();
    const templates = new Map<string, MeetingTemplate[]>([
        [snap.participantGroups.account, [demoTemplate]],
    ]);
    const templateAccount = (account: string) => {
        if (snap.settings.privacyMode || account !== owner())
            throw new Error('Account changed or privacy mode is enabled');
        return account;
    };
    const { actions, showDraft } = demoCreate(params, text);
    const view = (): Snapshot => ({
        ...snap,
        sync: snap.sync.error ? { ...snap.sync, error: text(snap.sync.error) } : snap.sync,
        events: snap.events.map(
            snap.settings.privacyMode
                ? (e) => privateEvent(e, lang())
                : (event) => {
                      const key = owner() + event.id;
                      const extra = extras.get(key);
                      return decorateMeeting(
                          displayEvent(event),
                          extra && displayExtras(key, extra),
                      );
                  },
        ),
        extraPreferences: snap.settings.privacyMode ? undefined : preferences.get(owner()),
        noteIds: snap.settings.privacyMode ? [] : snap.noteIds,
        mailUnread: snap.settings.privacyMode ? 0 : demoUnread,
        participantGroups: {
            account: owner(),
            groups: snap.settings.privacyMode ? [] : groups.list(owner()),
        },
    });
    const notes = new Map<string, string>();
    const listeners = new Set<(s: Snapshot) => void>();
    const emit = () => {
        for (const l of listeners) l(view());
    };
    const setExtraPreferences = (patch: Partial<ExtraPreferences>) => {
        const current = preferences.get(owner()) ?? DEFAULT_PREFERENCES;
        preferences.set(owner(), mergeExtraPreferences(current, patch));
        emit();
    };
    window.addEventListener('hashchange', emit);
    const api: OwaApi = {
        ...workdayMock(templateAccount),
        ...mockPlanningApi({
            snapshot: () => ({ ...snap, extraPreferences: preferences.get(owner()) }),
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
        ...mailMock(() => snap),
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
        ...demoOutbox(() => snap.settings.privacyMode),
        hideMini: async () => {
            setExtraPreferences({ mini: false });
            location.hash = '#/popup';
        },
        ...mockMcpApi(),
        ...mockReportsApi(
            () => snap.settings.privacyMode,
            () => snap.events,
            text,
        ),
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
        ...demoConnection(() => snap, text),
        ...mockUpdatesApi({
            version: () => snap.version,
            notice: () => snap.updateNotice ?? { enabled: false },
            update: (updateNotice) => {
                snap = { ...snap, updateNotice };
                emit();
            },
        }),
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
        meetingFiles: async (id, action, fileId) => demoFiles(snap, id, action, fileId),
        getDetails: async (id) =>
            snap.settings.privacyMode
                ? { attendees: [] }
                : detailsFor(snap.events.find((e) => e.id === id)!),
        ...demoResponses(params, (id, action, series) => {
            const source = snap.events.find((e) => e.id === id);
            if (source)
                snap = { ...snap, events: applyResponse(snap.events, source, action, series) };
            emit();
        }),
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

        openSettings: async () => go('#/settings'),
        openEditMeeting: async (id, slot) => {
            const event = snap.events.find((e) => e.id === id && e.isOrganizer);
            if (event && !snap.settings.privacyMode)
                showDraft({
                    ...demoEditPrefill(displayEvent(event), text),
                    ...slot,
                    body: detailsFor(event).bodyText,
                    agenda: editableAgenda(detailsFor(event).agenda),
                });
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
        deleteCancelled: async (id, all) => {
            const result = demoDelete(snap, id, all, lang());
            if (!result) return null;
            snap = { ...snap, events: result.events };
            emit();
            return { removed: result.removed, failed: 0 };
        },
        cancelMeeting: async () => ({ status: 'cancelledMeeting', invited: 2 }),
        ...mockWelcome(() => snap, lang, go),
        ...demoCalendar(go, () => snap, emit),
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
        ...actions,
    };
    connectPagesDemo(api, reviewEventId);
    return api;
}
