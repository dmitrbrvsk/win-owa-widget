// Owns the account, the sync loop and the current meeting list.
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';

import { diffEvents } from '../shared/changes';
import { DIAGNOSTIC_STAGES, diagnosticCode, initialDiagnostics } from '../shared/diagnostics';
import { dedupeEmails, isEmail, normalizeEmail } from '../shared/email';
import { isEffectivelyCancelled } from '../shared/events';
import { updatedMeeting } from '../shared/meetingEdit';
import { NoteBook } from '../shared/notes';
import { participantGroupAccount, ParticipantGroupBook } from '../shared/participantGroups';
import { checkServerUrl, serverKey, serverUrlError } from '../shared/serverUrl';
import {
    type AppSettings,
    type AvailabilityRequest,
    type AvailabilityResult,
    type CalendarEvent,
    type CertInfo,
    type ConnectionDiagnostics,
    type ConnectionTestResult,
    type CreateMeetingInput,
    type DiagnosticStage,
    type EditMeetingInput,
    type EventAttendee,
    type EventDetails,
    type MeetingBefore,
    type ParticipantGroupState,
    type PersonSuggestion,
    type RsvpAction,
    type SaveResult,
    type SettingsUpdate,
    type StatsRequest,
    type SyncState,
} from '../shared/types';
import { sanitizeUpdate } from '../shared/validate';

import { OwaClient } from './owa/client';
import { type MeetingField } from './owa/ewsMeeting';
import { OwaError } from './owa/http';
import { type OrgHierarchy, type PersonProfile } from './owa/people';
import { AccountData } from './accountData';
import { AttendeeSearch } from './attendeeSearch';
import { describeSyncError, offlineSyncState, trustedFingerprintFor } from './calendarConnection';
import { type CertificateApproval } from './certificateConsent';
import {
    demoAvailability,
    demoDetails,
    demoEvents,
    demoOrg,
    demoPeople,
    demoProfile,
    demoStatsEvents,
} from './demo';
import { RequestGate } from './limits';
import { describeError, log } from './log';
import {
    clearEventCache,
    hasUnassignedNotes,
    loadEventCache,
    loadParticipantGroups,
    loadPassword,
    loadSettings,
    saveEventCache,
    saveNotes,
    saveParticipantGroups,
    savePassword,
    saveSettings,
} from './store';
import { syncCalendar } from './syncCalendar';
import { SyncScheduler } from './syncScheduler';

export const STALE_MEETING_MESSAGE =
    'Встреча изменилась. Обновите календарь и откройте встречу заново';

export interface CalendarProfileStorage {
    partition: string;
    settings: AppSettings;
    loadPassword(account: AppSettings['account']): string | undefined;
    loadCache(owner: string): CalendarEvent[];
    saveCache(events: CalendarEvent[], owner: string): void;
    clearCache(): void;
    saveSettings(settings: AppSettings, password?: string): void;
    validateConnection?(account: AppSettings['account']): void;
}

// eslint-disable-next-line unicorn/prefer-event-target -- Electron integrations and existing listeners use named EventEmitter events with multiple payload arguments.
export class CalendarService extends EventEmitter {
    settings: AppSettings;
    events: CalendarEvent[] = [];
    sync: SyncState = { phase: 'idle' };
    readonly demo: boolean;

    private client?: OwaClient;
    private probe?: OwaClient;
    private generation = 0;
    private readonly scheduler: SyncScheduler;
    private inFlight?: Promise<void>;
    /** Wrong password latches automatic sync off, so a domain account is not locked out by retries. */
    private authLatched = false;
    /** Recovery is a native decision, capped independently of cache/client rebuilds. */
    private readonly authRecoveryGate = new RequestGate(1, 1, 30_000);
    /** The last certificate a server presented that Windows rejected (from sync or from a connection test). */
    private untrusted?: CertInfo;
    /** Demo mode only: meetings "created" in the form live here (no network), and survive the demo's reloads. */
    private demoCreated: CalendarEvent[] = [];
    private demoCreatedDetails = new Map<string, EventDetails>();
    /** The person's notes on meetings. In demo mode they live in memory only. */
    readonly local: AccountData;
    lastDiagnostics?: ConnectionDiagnostics;
    private readonly testGate = new RequestGate(1, 6, 60_000);
    /** Free/busy lookups: one at a time and 30 in ten minutes, whatever the window asks for. */
    private readonly availabilityGate = new RequestGate(1, 30, 10 * 60_000);
    private readonly peopleGate = new RequestGate(1, 30, 10 * 60_000);
    /**
     * The statistics window: one calendar view per period, one at a time. A period costs the server
     * more than a day does, so fewer are allowed than free/busy lookups — switching the period a few
     * times is fine, a page in a loop is not.
     */
    private readonly statsGate = new RequestGate(1, 20, 10 * 60_000);
    /**
     * Everything else a window can make the app ask the server for: opening a meeting card, answering
     * an invitation. Our own pages ask once per click; a page in a loop (or a bug) must not turn into
     * a flood of requests against the signed-in account.
     */
    private readonly requestGate = new RequestGate(3, 120, 10 * 60_000);
    private readonly attendeeSearch = new AttendeeSearch();

    constructor(
        demo: boolean,
        isOnline = () => true,
        private readonly profile?: CalendarProfileStorage,
    ) {
        super();
        this.demo = demo;
        this.settings = profile?.settings ?? loadSettings();
        this.local = new AccountData(participantGroupAccount(this.settings.account), demo);
        if (!demo && this.settings.account.serverUrl) {
            const owner = participantGroupAccount(this.settings.account);
            this.events = profile ? profile.loadCache(owner) : loadEventCache(owner);
        }
        if (!demo && !this.settings.account.serverUrl) this.sync = { phase: 'notConfigured' };
        this.scheduler = new SyncScheduler({
            interval: () => this.settings.syncIntervalMinutes * 60_000,
            online: () => demo || !this.settings.account.serverUrl || isOnline(),
            canSchedule: () =>
                !this.authLatched && !this.inFlight && (demo || !!this.settings.account.serverUrl),
            sync: () => this.syncNow('auto'),
            offline: () => this.setSync(offlineSyncState(this.sync.lastSuccess)),
        });
    }

    get accountRevision(): number {
        return this.generation;
    }

    start() {
        this.rebuildClient();
        this.scheduler.start();
    }

    stop() {
        this.scheduler.stop();
        this.generation += 1;
        this.client?.dispose();
        this.probe?.dispose();
        this.client = undefined;
        this.probe = undefined;
        this.inFlight = undefined;
    }

    setSharedSettings(settings: AppSettings) {
        const previous = this.settings;
        this.settings = { ...settings, account: previous.account };
        if (previous.syncIntervalMinutes !== settings.syncIntervalMinutes)
            this.scheduler.intervalChanged();
    }

    private passwordFor(account: AppSettings['account']): string | undefined {
        return this.profile
            ? this.profile.loadPassword(account)
            : loadPassword(serverKey(account.serverUrl));
    }

    private persistSettings(settings: AppSettings, password?: string) {
        if (this.profile) this.profile.saveSettings(settings, password);
        else saveSettings(settings);
    }

    private rebuildClient() {
        this.generation += 1;
        this.attendeeSearch.clear();
        this.inFlight = undefined;
        this.untrusted = undefined;
        this.client?.dispose();
        this.probe?.dispose();
        this.client = undefined;
        const a = this.settings.account;
        if (this.demo || !a.serverUrl) return;
        try {
            // The selected owner and the real transport must use the same auth mode, even if DPAPI
            // availability changes after settings load. A missing manual secret never enables SSO.
            const password = a.useWindowsAuth ? undefined : this.passwordFor(a);
            if (!a.useWindowsAuth && (!a.username || !password))
                throw new OwaError(
                    'auth',
                    'Пароль для ручного входа недоступен: повторно сохраните его в настройках',
                );
            this.client = new OwaClient({
                serverUrl: a.serverUrl,
                partition: this.profile?.partition ?? 'owa',
                useWindowsAuth: a.useWindowsAuth,
                username: a.useWindowsAuth ? undefined : a.username,
                password,
                trustedFingerprint: trustedFingerprintFor(a, a.serverUrl),
            });
        } catch (e) {
            log.warn(`account: ${describeError(e)}`);
            this.setSync({ phase: 'error', ...describeSyncError(e) });
        }
    }

    /** A captured request may finish after settings changed. Neither its data nor its errors survive. */
    private assertGeneration(generation: number) {
        if (generation !== this.generation)
            throw new Error('Аккаунт изменился: повторите действие');
    }

    private async request<T>(
        call: (client: OwaClient) => Promise<T>,
        gate?: RequestGate,
    ): Promise<T> {
        if (this.authLatched)
            throw new Error('Вход в Exchange не удался. Проверьте логин и пароль в настройках');
        const { client } = this;
        if (!client) throw new Error('Аккаунт не настроен');
        const { generation } = this;
        const release = gate?.enter();
        try {
            const result = await call(client);
            this.assertGeneration(generation);
            return result;
        } catch (error) {
            this.assertGeneration(generation);
            if (error instanceof OwaError && error.kind === 'auth') {
                this.authLatched = true;
                this.setSync({
                    phase: 'error',
                    lastSuccess: this.sync.lastSuccess,
                    ...describeSyncError(error),
                });
            }
            throw error;
        } finally {
            release?.();
        }
    }

    /** A callback supplied only by the main process; renderer arguments cannot grant a retry. */
    private async authorizeAuthenticationRetry(confirm?: () => Promise<boolean>): Promise<boolean> {
        if (!this.authLatched) return false;
        if (!confirm)
            throw new Error(
                'Вход заблокирован после ошибки: подтвердите повторную попытку в настройках',
            );
        const release = this.authRecoveryGate.enter();
        const { generation } = this;
        try {
            if (!(await confirm())) throw new Error('Повторный вход отменен');
            this.assertGeneration(generation);
            return true;
        } finally {
            release();
        }
    }

    private setSync(s: SyncState, cacheWriteFailed = this.sync.cacheWriteFailed) {
        this.sync = cacheWriteFailed ? { ...s, cacheWriteFailed } : s;
        this.emit('changed');
    }

    /**
     * Every sync, including one the person asked for, is skipped while the wrong-password latch is
     * set: a domain account locks out after a handful of failed logins, and "Обновить" (or a page
     * calling syncNow in a loop) must not be able to spend those attempts. The latch is cleared by
     * an account update with native retry consent. Cache and certificate operations never clear it.
     */
    syncNow(reason: 'auto' | 'manual' | 'popup' = 'manual'): Promise<void> {
        if (this.inFlight) return this.inFlight;
        if (this.authLatched) return Promise.resolve();
        if (
            reason === 'popup' &&
            this.sync.lastSuccess &&
            Date.now() - Date.parse(this.sync.lastSuccess) < 60_000
        ) {
            return Promise.resolve();
        }
        if (!this.scheduler.allowSync()) return Promise.resolve();
        let failure: unknown;
        const task = this.doSync()
            .then((result) => {
                failure = result;
            })
            .finally(() => {
                if (this.inFlight !== task) return;
                this.inFlight = undefined;
                this.scheduler.complete(failure);
            });
        this.inFlight = task;
        return task;
    }

    private async doSync() {
        if (this.demo) {
            this.events = this.demoCreated.length
                ? [...demoEvents(), ...this.demoCreated].toSorted((a, b) =>
                      a.start.localeCompare(b.start),
                  )
                : demoEvents();
            this.setSync({ phase: 'ok', lastSuccess: new Date().toISOString() });
            return;
        }
        if (!this.settings.account.serverUrl) {
            this.setSync({ phase: 'notConfigured' });
            return;
        }
        if (!this.client) this.rebuildClient();
        if (!this.client) return;

        const { generation } = this;
        this.setSync({ ...this.sync, phase: 'syncing' });
        let events: CalendarEvent[];
        try {
            events = await this.request(syncCalendar);
        } catch (e) {
            if (generation !== this.generation) return;
            if (e instanceof OwaError && e.cert) this.untrusted = e.cert;
            log.warn(`sync: failed: ${describeError(e)}`);
            this.setSync({
                phase: 'error',
                lastSuccess: this.sync.lastSuccess,
                ...describeSyncError(e),
            });
            return e;
        }
        if (generation !== this.generation || this.authLatched) return;

        const before = this.events;
        this.events = events.toSorted((a, b) => a.start.localeCompare(b.start));
        let cacheWriteFailed = false;
        try {
            const owner = participantGroupAccount(this.settings.account);
            if (this.profile) this.profile.saveCache(this.events, owner);
            else saveEventCache(this.events, owner);
        } catch (e) {
            cacheWriteFailed = true;
            log.warn(`cache: could not save the synced calendar: ${describeError(e)}`);
        }
        log.info(`sync: ok, ${events.length} events`);
        this.setSync({ phase: 'ok', lastSuccess: new Date().toISOString() }, cacheWriteFailed);
        // What moved, was cancelled or newly arrived since the list the widget showed a moment ago.
        const changes = diffEvents(before, this.events, new Date());
        if (changes.length) this.emit('changes', changes);
    }

    private find(id: string): CalendarEvent {
        const e = this.events.find((x) => x.id === id);
        if (!e) throw new Error('Встреча не найдена — обновите календарь');
        return e;
    }

    async details(id: string): Promise<EventDetails> {
        const e = this.find(id);
        if (this.demo) return this.demoCreatedDetails.get(e.id) ?? demoDetails(e);
        return this.request((client) => client.fetchDetails(e.id, e.changeKey), this.requestGate);
    }

    async attendeesForSearch(id: string): Promise<EventAttendee[]> {
        if (this.demo) return (await this.details(id)).attendees;
        const event = this.find(id);
        return this.attendeeSearch.load(event, (gate) =>
            this.request((client) => client.fetchDetails(id, event.changeKey), gate),
        );
    }

    /**
     * The meeting an answer with words may go to: someone else's, still standing, answerable. The window
     * names only the id, so it cannot say who the organizer is or turn its own meeting into an "answer".
     */
    replyTarget(id: string): CalendarEvent {
        const e = this.find(id);
        if (e.isOrganizer) throw new Error('Это ваша встреча: на неё нельзя ответить организатору');
        if (!e.changeKey) throw new Error('На это приглашение нельзя ответить');
        if (isEffectivelyCancelled(e)) throw new Error('Встреча отменена');
        return e;
    }

    /** `message` is the text that goes to the organizer with the answer; without it the answer goes as it always did. */
    async respond(id: string, action: RsvpAction, message?: string): Promise<void> {
        const e = this.find(id);
        if (!this.demo) {
            await this.request(
                (client) => client.respond(e.id, e.changeKey, action, message),
                this.requestGate,
            );
        }
        // Optimistic update; the next sync brings the server's truth (and a new ChangeKey).
        const responseType = (
            { accept: 'accepted', tentative: 'tentative', decline: 'declined' } as const
        )[action];
        this.events = this.events.map((event) =>
            event.id === e.id ? { ...event, responseType } : event,
        );
        this.emit('changed');
        if (!this.demo) {
            const { generation } = this;
            setTimeout(() => {
                if (generation === this.generation) void this.syncNow('manual');
            }, 1500);
        }
    }

    // ---------- Create a meeting ----------

    /**
     * Creates a meeting that the caller has already validated and the person has already confirmed
     * (see `MeetingGate`). Demo mode only adds it to the in-memory list: nothing leaves the machine.
     */
    async createMeeting(m: CreateMeetingInput): Promise<void> {
        if (this.demo) {
            this.addDemoMeeting(m);
            return;
        }
        if (!this.client) throw new Error('Аккаунт не настроен: укажите сервер в настройках');
        // After a wrong password the login is not tried again by itself (it could lock the domain account).
        if (this.authLatched)
            throw new Error('Вход в Exchange не удался. Проверьте логин и пароль в настройках');
        const { generation } = this;
        try {
            await this.request((client) => client.createMeeting(m));
        } catch (e) {
            this.assertGeneration(generation);
            // The answer was lost: the meeting may exist, so the calendar is refreshed to show what is really there.
            if (e instanceof OwaError && e.kind === 'network')
                void this.refreshAfterChange(generation);
            throw e;
        }
        void this.refreshAfterChange(generation);
    }

    get accountRecovery() {
        return this.local.recovery;
    }
    recoverAccountData(owner: string, revision: number): void {
        if (
            revision !== this.accountRevision ||
            owner !== participantGroupAccount(this.settings.account)
        )
            throw new Error('Аккаунт изменился: повторите восстановление');
        try {
            this.local.recover();
        } finally {
            this.emit('changed');
        }
    }

    participantGroupState(): ParticipantGroupState {
        const account = participantGroupAccount(this.settings.account);
        const groups = this.profile ? loadParticipantGroups() : this.local.groups;
        return { account, groups: groups.list(account) };
    }
    private checkGroupAccount(account: unknown): string {
        const expected = participantGroupAccount(this.settings.account);
        if (account !== expected)
            throw new Error('Аккаунт изменился: откройте поиск времени заново');
        return expected;
    }
    saveParticipantGroup(account: unknown, input: unknown) {
        this.local.assertWritable();
        const key = this.checkGroupAccount(account);
        const next = this.profile
            ? loadParticipantGroups()
            : ParticipantGroupBook.parse(this.local.groups.toJSON());
        const saved = next.save(key, input, randomUUID);
        if (!this.demo && !saveParticipantGroups(next))
            throw new Error('Группу нельзя сохранить: недоступно шифрование Windows');
        this.local.groups = next;
        this.emit('changed');
        return saved;
    }
    deleteParticipantGroup(account: unknown, id: unknown) {
        this.local.assertWritable();
        const key = this.checkGroupAccount(account);
        const next = this.profile
            ? loadParticipantGroups()
            : ParticipantGroupBook.parse(this.local.groups.toJSON());
        next.remove(key, id);
        if (!this.demo && !saveParticipantGroups(next))
            throw new Error('Группу нельзя удалить: недоступно шифрование Windows');
        this.local.groups = next;
        this.emit('changed');
    }
    setPrivacyMode(enabled: unknown) {
        if (typeof enabled !== 'boolean') throw new Error('Недопустимый режим приватности');
        const prev = this.settings;
        const next = { ...prev, privacyMode: enabled };
        if (!this.demo) this.persistSettings(next);
        this.settings = next;
        this.emit('settings', prev, next);
        this.emit('changed');
    }

    // ---------- Notes ----------

    hasUnassignedNotes(): boolean {
        return !this.demo && hasUnassignedNotes();
    }

    noteIds(): string[] {
        return this.local.notes.ids();
    }

    getNote(id: string): string {
        // eslint-disable-next-line unicorn/no-unused-array-method-return -- This custom lookup throws if the meeting is absent; it validates membership in the current account before proceeding.
        this.find(id);
        return this.local.notes.get(id);
    }

    /** Keeps the note on a meeting that is in the calendar; an empty text removes it. Not written when it cannot be encrypted. */
    setNote(id: string, text: string): void {
        this.local.assertWritable();
        const e = this.find(id);
        const now = new Date();
        const next = NoteBook.parse(this.local.notes.toJSON(), now);
        next.set(id, text, e.start, now);
        next.prune(now);
        if (!this.demo && !saveNotes(next, participantGroupAccount(this.settings.account)))
            throw new Error(
                'Заметку нельзя сохранить: на этом компьютере недоступно шифрование Windows',
            );
        this.local.notes = next;
        this.emit('changed');
    }

    /** Deletes every note; returns how many there were. */
    clearNotes(): number {
        this.local.assertWritable();
        const n = this.local.notes.size;
        const next = new NoteBook();
        if (!this.demo && !saveNotes(next, participantGroupAccount(this.settings.account)))
            throw new Error('Заметки нельзя удалить: недоступно шифрование Windows');
        this.local.notes = next;
        this.emit('changed');
        return n;
    }

    /** The short tour has been seen: remembered on its own, without going through the settings form. */
    markWelcomeDone() {
        if (this.settings.welcomeDone) return;
        this.settings = { ...this.settings, welcomeDone: true };
        this.persistSettings(this.settings);
        this.emit('changed');
    }

    /**
     * What the meeting is right now, as the main process knows it: the synced list for the fields it
     * holds, the server for the description and the attendee lists. This is the "before" of a change —
     * it is never taken from the window, so a window cannot claim a change that was not made.
     */
    async meetingBefore(
        id: string,
        verifyEdit = false,
        strictVersion = false,
    ): Promise<MeetingBefore> {
        const { generation } = this;
        const e = this.find(id);
        if (!e.isOrganizer)
            throw new Error('Менять и отменять можно только встречи, которые вы организуете');
        if (isEffectivelyCancelled(e)) throw new Error('Эта встреча уже отменена');
        const details = await this.details(id);
        this.assertGeneration(generation);
        let occurrence = verifyEdit && e.isRecurring === true;
        if (verifyEdit && !this.demo) {
            const item = await this.request(
                (client) => client.verifyCalendarItem(e.id),
                this.requestGate,
            );
            // Attaching a fresh key to stale occurrence fields would defeat NeverOverwrite.
            if (
                (strictVersion && item.changeKey !== e.changeKey) ||
                (item.occurrence ? item.changeKey !== e.changeKey : occurrence)
            )
                throw new Error(STALE_MEETING_MESSAGE);
            occurrence = item.occurrence;
        }
        this.assertGeneration(generation);
        const of = (kind: 'required' | 'optional') =>
            details.attendees
                .filter((a) => a.kind === kind && isEmail(a.email ?? ''))
                .map((a) => normalizeEmail(a.email!));
        return {
            id: e.id,
            changeKey: e.changeKey,
            occurrence,
            isAllDay: e.isAllDay,
            showAs: e.showAs,
            isPrivate: e.isPrivate,
            title: e.title,
            start: e.start,
            end: e.end,
            location: e.location ?? '',
            body: details.bodyText ?? '',
            requiredAttendees: dedupeEmails(of('required')),
            optionalAttendees: dedupeEmails(of('optional')),
        };
    }

    /** Sends a change the caller has already validated and the person has already confirmed. */
    async updateMeeting(
        before: MeetingBefore,
        after: EditMeetingInput,
        fields: readonly MeetingField[],
    ): Promise<void> {
        if (this.demo) {
            this.updateDemoMeeting(before, after);
            return;
        }
        // eslint-disable-next-line unicorn/no-unused-array-method-return -- This custom lookup throws if the meeting is absent; it validates membership in the current account before proceeding.
        this.find(before.id);
        if (!this.client) throw new Error('Аккаунт не настроен: укажите сервер в настройках');
        if (this.authLatched)
            throw new Error('Вход в Exchange не удался. Проверьте логин и пароль в настройках');
        const { generation } = this;
        try {
            await this.request((client) => client.updateMeeting(before, after, fields));
        } catch (e) {
            this.assertGeneration(generation);
            if (e instanceof OwaError && e.kind === 'network')
                void this.refreshAfterChange(generation);
            throw e;
        }
        void this.refreshAfterChange(generation);
    }

    /** Calls a meeting off; everyone invited is told by the server. Already validated and confirmed. */
    async cancelMeeting(before: MeetingBefore): Promise<void> {
        if (this.demo) {
            this.events = this.events.filter((e) => e.id !== before.id);
            this.demoCreated = this.demoCreated.filter((e) => e.id !== before.id);
            this.emit('changed');
            return;
        }
        // eslint-disable-next-line unicorn/no-unused-array-method-return -- This custom lookup throws if the meeting is absent; it validates membership in the current account before proceeding.
        this.find(before.id);
        if (!this.client) throw new Error('Аккаунт не настроен: укажите сервер в настройках');
        if (this.authLatched)
            throw new Error('Вход в Exchange не удался. Проверьте логин и пароль в настройках');
        const { generation } = this;
        try {
            await this.request((client) => client.cancelMeeting(before.id, before.changeKey));
        } catch (e) {
            this.assertGeneration(generation);
            if (e instanceof OwaError && e.kind === 'network')
                void this.refreshAfterChange(generation);
            throw e;
        }
        void this.refreshAfterChange(generation);
    }

    private updateDemoMeeting(before: MeetingBefore, after: EditMeetingInput) {
        const apply = (event: CalendarEvent) => updatedMeeting(event, after);
        this.events = this.events.map(apply).toSorted((a, b) => a.start.localeCompare(b.start));
        this.demoCreated = this.demoCreated.map(apply);
        this.demoCreatedDetails.set(before.id, {
            attendees: [
                ...after.requiredAttendees.map((a) => ({
                    name: a,
                    email: a,
                    kind: 'required' as const,
                    response: 'notResponded' as const,
                })),
                ...after.optionalAttendees.map((a) => ({
                    name: a,
                    email: a,
                    kind: 'optional' as const,
                    response: 'notResponded' as const,
                })),
            ],
            bodyText: after.body || undefined,
        });
        this.emit('changed');
    }

    /** A sync that is already running started before the change; wait for it, then load again. */
    private async refreshAfterChange(generation: number) {
        await this.inFlight?.catch(() => {});
        if (generation !== this.generation) return;
        await this.syncNow('manual');
    }

    private addDemoMeeting(m: CreateMeetingInput) {
        const id = `demo-new-${this.demoCreated.length + 1}`;
        const event: CalendarEvent = {
            id,
            changeKey: `ck-${id}`,
            title: m.title,
            start: m.start,
            end: m.end,
            isAllDay: m.isAllDay === true,
            showAs: m.showAs,
            isPrivate: m.isPrivate,
            location: m.location || undefined,
            bodyPreview: m.body ? m.body.replaceAll(/\s+/g, ' ').slice(0, 600) : undefined,
            platform: 'generic',
            isCancelled: false,
            isOrganizer: true,
            responseType: 'organizer',
            categories: [],
            isRecurring: false,
        };
        if (this.demoCreated.length >= 50) this.demoCreated.shift();
        this.demoCreated.push(event);
        this.demoCreatedDetails.set(id, {
            attendees: [
                ...m.requiredAttendees.map((a) => ({
                    name: a,
                    email: a,
                    kind: 'required' as const,
                    response: 'notResponded' as const,
                })),
                ...m.optionalAttendees.map((a) => ({
                    name: a,
                    email: a,
                    kind: 'optional' as const,
                    response: 'notResponded' as const,
                })),
            ],
            bodyText: m.body || undefined,
        });
        this.events = [...this.events, event].toSorted((a, b) => a.start.localeCompare(b.start));
        this.emit('changed');
    }

    /**
     * Directory suggestions for the recipients field. A failure only means "no suggestions": typing an
     * address by hand still works. Nothing here logs the query (it is what the person is typing).
     */
    async resolvePeople(query: string): Promise<PersonSuggestion[]> {
        if (this.demo) return demoPeople(query);
        if (!this.client || this.authLatched) return [];
        try {
            return await this.request((client) => client.resolveNames(query));
        } catch (e) {
            log.warn(`resolve: failed: ${describeError(e)}`);
            return [];
        }
    }

    /**
     * Free/busy for the people in `req` (already validated) and, when the server tells, the user's
     * own mailbox. Demo mode answers with fictional data and makes no request.
     */
    async availability(req: AvailabilityRequest): Promise<AvailabilityResult> {
        const release = this.availabilityGate.enter();
        try {
            if (this.demo) return demoAvailability(req);
            return await this.request((client) =>
                client.getAvailability(req.emails, new Date(req.start), new Date(req.end)),
            );
        } catch (e) {
            // Counts and kinds only: the addresses the person typed never go to the log.
            log.warn(`availability: failed: ${describeError(e)}`);
            throw e;
        } finally {
            release();
        }
    }

    // ---------- Meeting statistics ----------

    // ---------- Address book beyond search ----------

    /** Someone's place in the Exchange organization chart; undefined when the address book has nobody. */
    async organizationHierarchy(email: string): Promise<OrgHierarchy | undefined> {
        if (this.demo) return demoOrg();
        return this.request((client) => client.organizationHierarchy(email), this.peopleGate);
    }

    async personProfile(email: string): Promise<PersonProfile | undefined> {
        if (this.demo) return demoProfile(email);
        return this.request((client) => client.personProfile(email), this.peopleGate);
    }

    /** The signed-in user's own SMTP address, when Exchange tells it. */
    async ownAddress(): Promise<string | undefined> {
        if (this.demo) return 'demo.me@example.com';
        if (!this.client || this.authLatched) return undefined;
        try {
            return await this.request((client) => client.ownAddress());
        } catch {
            return undefined;
        }
    }

    /**
     * The meetings of one period (already validated: at most 60 days) for the statistics window.
     * The period is requested from Exchange with the same bounded calendar query used by sync.
     * The answer is not cached and does not replace the synced list: it belongs to that window only.
     */
    async statsEvents(req: StatsRequest): Promise<CalendarEvent[]> {
        const release = this.statsGate.enter();
        try {
            if (this.demo) return demoStatsEvents(req);
            if (!this.client) throw new Error('Аккаунт не настроен');
            // After a wrong password the login is not tried again by itself (it could lock the domain account).
            if (this.authLatched)
                throw new Error('Вход в Exchange не удался. Проверьте логин и пароль в настройках');
            return await this.request((client) =>
                client.fetchCalendarView(new Date(req.start), new Date(req.end)),
            );
        } catch (e) {
            // Counts and kinds only: what the period holds never goes to the log.
            log.warn(`stats: failed: ${describeError(e)}`);
            throw e;
        } finally {
            release();
        }
    }

    /**
     * "Reset cache": forgets the saved meeting list and the session with the server, then loads
     * everything again. The password, the certificate pin and the settings are left alone. The list
     * restarts empty, so what is loaded next is not announced as a flood of "new invitations".
     */
    async clearCache() {
        // Rebuilding aborts the old client and invalidates all of its outstanding results.
        this.rebuildClient();
        log.info('cache: cleared on request');
        this.events = [];
        if (this.profile) this.profile.clearCache();
        else clearEventCache();
        this.emit('cacheCleared');
        this.emit('changed');
        void this.syncNow('manual');
    }

    /**
     * The server a settings update would switch to, or null when it stays the same. Switching is
     * what points the password and the Windows identity at a new place, so the caller asks the
     * person to confirm it in a native dialog first.
     */
    serverChangeOf(update: unknown): string | null {
        if (this.demo) return null;
        const next = serverKey(sanitizeUpdate(update, this.settings).settings.account.serverUrl);
        return next && next !== serverKey(this.settings.account.serverUrl) ? next : null;
    }

    private editedAccount(account: AppSettings['account']): AppSettings['account'] {
        if (!this.profile?.validateConnection) return { ...this.settings.account };
        const address = checkServerUrl(account.serverUrl);
        if (!address.ok) throw new Error(serverUrlError(address));
        const next = {
            ...account,
            serverUrl: address.url.replace(/^https:\/\//, ''),
            useWindowsAuth: !account.username,
        };
        if (participantGroupAccount(next) !== participantGroupAccount(this.settings.account)) {
            delete next.trustedCertHost;
            delete next.trustedCertFingerprint;
            this.profile.validateConnection(next);
        }
        return next;
    }

    async applySettings(
        update: SettingsUpdate,
        confirmRetry?: () => Promise<boolean>,
    ): Promise<SaveResult> {
        const prev = this.settings;
        const { generation } = this;
        // Whatever the renderer sent is rebuilt field by field: types, enums and ranges are enforced here.
        // The certificate pin and hasPassword are copied from the current state, never from the page.
        const clean = sanitizeUpdate(update, prev);
        if (this.profile) clean.settings.account = this.editedAccount(clean.settings.account);
        if (clean.settings.account.serverUrl) {
            const check = checkServerUrl(clean.settings.account.serverUrl);
            if (!check.ok) throw new Error(serverUrlError(check));
            clean.settings.account.serverUrl = check.url.replace(/^https:\/\//, '');
        }
        const { account } = clean.settings;
        const credentialsChanged =
            clean.password !== undefined ||
            JSON.stringify({ ...prev.account, hasPassword: 0 }) !==
                JSON.stringify({ ...account, hasPassword: 0 });
        const retryApproved = credentialsChanged
            ? await this.authorizeAuthenticationRetry(confirmRetry)
            : false;
        this.assertGeneration(generation);
        const previousOwner = participantGroupAccount(prev.account);
        const ownerChanged = !!this.profile && participantGroupAccount(account) !== previousOwner;
        const password = clean.password ?? (ownerChanged ? '' : undefined);
        this.profile?.validateConnection?.(account);
        const credentials = this.prepareCredentials(account, password, prev.account);
        const passwordRemoved =
            credentials.passwordRemoved || (ownerChanged && prev.account.hasPassword && !password);
        const next = { ...clean.settings, account: credentials.account };
        this.persistSettings(next, password);
        this.settings = next;
        if (retryApproved || ownerChanged) this.authLatched = false;

        const accountChanged =
            clean.password !== undefined ||
            JSON.stringify({ ...prev.account, hasPassword: 0 }) !==
                JSON.stringify({ ...this.settings.account, hasPassword: 0 });
        if (accountChanged) {
            this.scheduler.connectionChanged(
                serverKey(account.serverUrl) !== serverKey(prev.account.serverUrl),
            );
            this.local.load(participantGroupAccount(this.settings.account));
            this.lastDiagnostics = undefined;
            this.events = [];
            try {
                if (this.profile) this.profile.clearCache();
                else clearEventCache();
            } catch {
                log.warn(
                    'cache: could not remove the old account cache; owner check still applies',
                );
            }
            this.sync = { phase: this.settings.account.serverUrl ? 'idle' : 'notConfigured' };
            this.emit('cacheCleared');
            this.rebuildClient();
            this.emit('accountChanged', previousOwner);
            void this.syncNow('manual');
        }
        if (prev.syncIntervalMinutes !== this.settings.syncIntervalMinutes)
            this.scheduler.intervalChanged();
        this.emit('settings', prev, this.settings);
        this.emit('changed');
        return { passwordRemoved };
    }

    private prepareCredentials(
        account: AppSettings['account'],
        password: string | undefined,
        previous: AppSettings['account'],
    ) {
        const key = serverKey(account.serverUrl);
        let { hasPassword } = previous;
        let passwordRemoved = false;
        if (password !== undefined) {
            if (this.profile && account.useWindowsAuth && password)
                throw new Error('Этот аккаунт использует вход Windows');
            hasPassword = this.profile
                ? Boolean(password)
                : savePassword(password || undefined, key) && !!password;
        } else if (!this.profile && hasPassword && key !== serverKey(previous.serverUrl)) {
            savePassword(undefined, key);
            hasPassword = false;
            passwordRemoved = true;
        }
        return {
            passwordRemoved,
            account: {
                ...account,
                hasPassword,
                useWindowsAuth: this.profile
                    ? account.useWindowsAuth
                    : !account.username || !hasPassword,
            },
        };
    }

    async testConnection(
        update: SettingsUpdate,
        progress?: (d: ConnectionDiagnostics) => void,
        confirmRetry?: () => Promise<boolean>,
    ): Promise<ConnectionTestResult> {
        if (this.profile?.validateConnection) {
            const draft = this.editedAccount(
                sanitizeUpdate(update, this.settings).settings.account,
            );
            if (participantGroupAccount(draft) !== participantGroupAccount(this.settings.account))
                throw new Error('Сохраните параметры аккаунта перед проверкой подключения');
        }
        const release = this.testGate.enter();
        const { generation } = this;
        try {
            const retryApproved = await this.authorizeAuthenticationRetry(confirmRetry);
            this.assertGeneration(generation);
            return await this.doTestConnection(update, progress, retryApproved);
        } finally {
            release();
        }
    }
    private async doTestConnection(
        update: SettingsUpdate,
        progress?: (d: ConnectionDiagnostics) => void,
        retryApproved = false,
    ): Promise<ConnectionTestResult> {
        const { generation } = this;
        const diagnostics = initialDiagnostics();
        const emit = () => {
            if (generation !== this.generation) return;
            this.lastDiagnostics = structuredClone(diagnostics);
            progress?.(structuredClone(diagnostics));
        };
        const passed = (stage: DiagnosticStage) => {
            if (diagnostics.stages[stage] === 'passed') return;
            diagnostics.stages[stage] = 'passed';
            const next = DIAGNOSTIC_STAGES[DIAGNOSTIC_STAGES.indexOf(stage) + 1];
            if (next && diagnostics.stages[next] === 'pending')
                diagnostics.stages[next] = 'running';
            emit();
        };
        emit();
        if (this.demo) {
            for (const stage of DIAGNOSTIC_STAGES) diagnostics.stages[stage] = 'skipped';
            emit();
            return { ok: true, message: 'Демо-режим: подключение не проверялось', diagnostics };
        }
        const clean = sanitizeUpdate(update, this.settings);
        const a = this.profile ? this.settings.account : clean.settings.account;
        let client: OwaClient | undefined;
        try {
            if (this.authLatched && !retryApproved)
                throw new OwaError(
                    'auth',
                    'Вход заблокирован после ошибки: подтвердите повторную попытку в настройках',
                );
            const password =
                clean.password === undefined ? this.passwordFor(a) : clean.password || undefined;
            const useWindowsAuth = this.profile ? a.useWindowsAuth : !a.username || !password;
            if (!useWindowsAuth && !password) throw new Error('Введите пароль для ручного входа');
            client = new OwaClient({
                serverUrl: a.serverUrl,
                partition: this.profile ? `${this.profile.partition}-test` : 'owa-test',
                onConnectionStage: passed,
                useWindowsAuth,
                username: useWindowsAuth ? undefined : a.username,
                password: useWindowsAuth ? undefined : password,
                trustedFingerprint: trustedFingerprintFor(this.settings.account, a.serverUrl),
            });
            this.probe = client;
            log.info(`test: connecting to ${client.host}`);
            const now = new Date();
            const events = await client.fetchCalendarView(
                new Date(now.getFullYear(), now.getMonth(), now.getDate()),
                new Date(now.getTime() + 7 * 86_400_000),
            );
            this.assertGeneration(generation);
            passed('calendar');
            log.info(`test: ok, ${events.length} events`);
            // A successful probe using saved credentials can resume sync. Unsaved credentials cannot:
            // the active client would otherwise retry the old password without another native decision.
            if (
                retryApproved &&
                clean.password === undefined &&
                participantGroupAccount(a) === participantGroupAccount(this.settings.account)
            ) {
                this.authLatched = false;
                this.rebuildClient();
                void this.syncNow('manual');
            }
            return {
                ok: true,
                message: `Подключено. Встреч на неделю: ${events.length}`,
                eventCount: events.length,
                diagnostics,
            };
        } catch (e) {
            if (generation !== this.generation)
                return { ok: false, message: 'Аккаунт изменился: повторите проверку' };
            if (e instanceof OwaError && e.cert) this.untrusted = e.cert;
            if (e instanceof OwaError && e.kind === 'auth') {
                this.authLatched = true;
                this.setSync({
                    phase: 'error',
                    lastSuccess: this.sync.lastSuccess,
                    ...describeSyncError(e),
                });
            }
            log.warn(`test: failed: ${describeError(e)}`);
            const d = describeSyncError(e);
            diagnostics.errorKind = d.errorKind;
            if (e instanceof OwaError) {
                diagnostics.httpStatus = e.status;
                diagnostics.errorCode = diagnosticCode(e.detail);
                if (e.status || e.kind === 'certificate') diagnostics.stages.server = 'passed';
                if (e.status) diagnostics.stages.certificate = 'passed';
            }
            let failed: DiagnosticStage = 'server';
            if (d.errorKind === 'certificate') failed = 'certificate';
            else if (diagnostics.stages.auth === 'passed') failed = 'calendar';
            else if (diagnostics.stages.certificate === 'passed') failed = 'auth';
            diagnostics.stages[failed] = 'failed';
            for (const stage of DIAGNOSTIC_STAGES)
                if (
                    diagnostics.stages[stage] === 'running' ||
                    diagnostics.stages[stage] === 'pending'
                )
                    diagnostics.stages[stage] = 'skipped';
            emit();
            return {
                ok: false,
                message: d.error ?? 'Ошибка',
                untrustedCert: d.untrustedCert,
                diagnostics,
            };
        } finally {
            client?.dispose();
            if (this.probe === client) this.probe = undefined;
        }
    }

    /** The certificate a trust prompt may show: the one a server presented and Windows rejected. */
    pendingCertificate(): CertInfo | undefined {
        return this.untrusted;
    }

    /**
     * Consume native approval without yielding: the account, host and fingerprint must still match
     * the certificate shown in the dialog, even if another task ran after the helper returned.
     */
    async trustCertificate(approval: CertificateApproval) {
        const pending = this.untrusted;
        if (
            approval.accountRevision !== this.generation ||
            pending?.host !== approval.host ||
            pending.fingerprint !== approval.fingerprint
        )
            throw new Error('Сертификат изменился — обновите календарь и повторите');
        log.info(`certificate pinned for ${pending.host}: ${pending.fingerprint}`);
        this.untrusted = undefined;
        this.settings = {
            ...this.settings,
            account: {
                ...this.settings.account,
                trustedCertFingerprint: pending.fingerprint,
                trustedCertHost: pending.host,
            },
        };
        this.persistSettings(this.settings);
        this.rebuildClient();
        this.emit('changed');
        void this.syncNow('manual');
    }

    forgetCertificate() {
        if (!this.settings.account.trustedCertFingerprint) return;
        log.info(`certificate pin removed for ${this.settings.account.trustedCertHost}`);
        this.settings = {
            ...this.settings,
            account: {
                ...this.settings.account,
                trustedCertFingerprint: undefined,
                trustedCertHost: undefined,
            },
        };
        this.persistSettings(this.settings);
        this.rebuildClient();
        this.scheduler.schedule();
        this.emit('changed');
    }
}
