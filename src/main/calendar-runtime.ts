import { participantGroupAccount } from '../shared/participant-groups';
import { checkServerUrl, serverKey, serverUrlError } from '../shared/server-url';
import {
    type AppSettings,
    type CalendarEvent,
    type CertInfo,
    type ConnectionDiagnostics,
    type EventDetails,
    type ResponseType,
    type SyncState,
} from '../shared/types';

import { OwaClient } from './owa/client';
import { markUnsent } from './owa/errors';
import { OwaError } from './owa/http';
import { AccountData } from './account-data';
import { AttendeeSearch } from './attendee-search';
import { CalendarSessions, describeSyncError, offlineSyncState } from './calendar-connection';
import { synchronize } from './calendar-sync';
import { RequestGate } from './limits';
import { describeError, log } from './log';
import { RequestQueue } from './request-queue';
import { clearEventCache, loadEventCache, loadPassword, loadSettings, saveSettings } from './store';
import { SyncScheduler } from './sync-scheduler';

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

/** Per-account state shared only by the services owned by one CalendarService. */
export class CalendarRuntime {
    settings: AppSettings;
    events: CalendarEvent[] = [];
    sync: SyncState = { phase: 'idle' };
    readonly demo: boolean;

    readonly sessions: CalendarSessions;
    client?: OwaClient;
    probe?: OwaClient;
    generation = 0;
    /** Answers sent since the running sync started: its older list must not undo them. */
    readonly answersDuringSync = new Map<string, ResponseType>();
    readonly removedDuringSync = new Set<string>();
    readonly scheduler: SyncScheduler;
    inFlight?: Promise<void>;
    /** Wrong password latches automatic sync off, so a domain account is not locked out by retries. */
    authLatched = false;
    /** Recovery is a native decision, capped independently of cache/client rebuilds. */
    readonly authRecoveryGate = new RequestGate(1, 1, 30_000);
    /** The last certificate a server presented that Windows rejected (from sync or from a connection test). */
    untrusted?: CertInfo;
    /** Demo mode only: meetings "created" in the form live here (no network), and survive the demo's reloads. */
    demoCreated: CalendarEvent[] = [];
    demoCreatedDetails = new Map<string, EventDetails>();
    /** The person's notes on meetings. In demo mode they live in memory only. */
    readonly local: AccountData;
    lastDiagnostics?: ConnectionDiagnostics;
    /**
     * Everything else a window can make the app ask the server for: opening a meeting card, answering
     * an invitation. Our own pages ask once per click; a page in a loop (or a bug) must not turn into
     * a flood of requests against the signed-in account.
     */
    readonly requestGate = new RequestGate(3, 120, 10 * 60_000);
    /** Mail tools have a budget of their own: a busy assistant must not block meeting cards and answers. */
    private readonly mailQueue = new RequestQueue(3, 600, 10 * 60_000);
    readonly attendeeSearch = new AttendeeSearch();

    constructor(
        demo: boolean,
        isOnline: () => boolean,
        readonly profile: CalendarProfileStorage | undefined,
        readonly emit: (event: string, ...args: unknown[]) => void,
    ) {
        this.demo = demo;
        this.sessions = new CalendarSessions(profile?.partition ?? 'owa');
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

    passwordFor(account: AppSettings['account']): string | undefined {
        return this.profile
            ? this.profile.loadPassword(account)
            : loadPassword(serverKey(account.serverUrl));
    }

    persistSettings(settings: AppSettings, password?: string) {
        if (this.profile) this.profile.saveSettings(settings, password);
        else saveSettings(settings);
    }

    rebuildClient() {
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
                ...this.sessions.options(a, a.serverUrl, 'sync'),
                useWindowsAuth: a.useWindowsAuth,
                username: a.useWindowsAuth ? undefined : a.username,
                password,
            });
        } catch (e) {
            log.warn(`account: ${describeError(e)}`);
            this.setSync({ phase: 'error', ...describeSyncError(e) });
        }
    }

    /** A captured request may finish after settings changed. Neither its data nor its errors survive. */
    assertGeneration(generation: number) {
        if (generation !== this.generation)
            throw new Error('Аккаунт изменился: повторите действие');
    }

    async request<T>(call: (client: OwaClient) => Promise<T>, gate?: RequestGate): Promise<T> {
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

    /** Mail for the inbox and MCP. A failure before `call` starts is marked: the server has not seen the request. */
    async requestMail<T>(call: (client: OwaClient) => Promise<T>, confirmed: boolean): Promise<T> {
        const { generation } = this;
        let started = false;
        try {
            const release = await this.mailQueue.enter(confirmed);
            try {
                // The account may have changed while the request was waiting for its turn.
                this.assertGeneration(generation);
                return await this.request((client) => {
                    started = true;
                    return call(client);
                });
            } finally {
                release();
            }
        } catch (error) {
            if (!started) markUnsent(error);
            throw error;
        }
    }

    /** A callback supplied only by the main process; renderer arguments cannot grant a retry. */
    async authorizeAuthenticationRetry(confirm?: () => Promise<boolean>): Promise<boolean> {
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

    setSync(s: SyncState, cacheWriteFailed = this.sync.cacheWriteFailed) {
        this.sync = cacheWriteFailed ? { ...s, cacheWriteFailed } : s;
        this.emit('changed');
    }

    find(id: string): CalendarEvent {
        const e = this.events.find((x) => x.id === id);
        if (!e) throw new Error('Встреча не найдена — обновите календарь');
        return e;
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
        // The last successful range belonged to the discarded events, even if refresh fails.
        this.sync = { ...this.sync, lastSuccess: undefined };
        if (this.profile) this.profile.clearCache();
        else clearEventCache();
        this.emit('cacheCleared');
        this.emit('changed');
        void this.syncNow('manual');
    }

    editedAccount(account: AppSettings['account']): AppSettings['account'] {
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

    syncNow(reason: 'auto' | 'manual' | 'popup' = 'manual') {
        return synchronize(this, reason);
    }
}
