import { EventEmitter } from 'node:events';

import { accountOwner } from '../shared/account-owner';
import { accountColor, accountLabel, type AccountSummary } from '../shared/accounts';
import { type EventChange } from '../shared/changes';
import { type AppSettings, type AvailabilityRequest, type SyncState } from '../shared/types';

import {
    type AccountProfiles,
    emptyAccountSettings,
    loadAccountProfiles,
    loadSharedSettings,
    profileSummary,
    readAccountPassword,
    type SavedAccount,
    stageAccountPassword,
    writeAccountPassword,
    writeAccountProfiles,
} from './account-profiles';
import {
    aggregateSync,
    cleanConference,
    finishRemovals,
    prepareAccount,
    validateConnection,
} from './account-registry';
import { prunePasswords } from './account-removal';
import { combinedAvailability } from './calendar-availability';
import { CalendarEventIndex } from './calendar-event-index';
import { calendarProfileStorage } from './calendar-profile-storage';
import { CalendarService } from './calendar-service';

// eslint-disable-next-line unicorn/prefer-event-target -- CalendarService and the application already use named EventEmitter events.
export class CalendarAccounts extends EventEmitter {
    private readonly runtimes = new Map<string, CalendarService>();
    private readonly ownerRevisions = new WeakMap<CalendarService, number>();
    private readonly eventIndex = new CalendarEventIndex();
    private profiles: AccountProfiles;
    private global: AppSettings;
    private running = false;
    readonly empty: CalendarService;
    revision = 0;

    constructor(private readonly isOnline = () => true) {
        super();
        this.profiles = loadAccountProfiles();
        this.global = this.profiles.shared ?? loadSharedSettings();
        this.empty = this.createService();
        this.empty.on('changed', () => this.changed());
        this.empty.on('settings', (before, after) => this.emit('settings', before, after));
        this.finishRemovals();
        for (const profile of this.profiles.accounts) {
            prunePasswords(profile, this.profiles.legacyPending);
            this.finishConferenceCleanup(profile.id);
            this.attach(profile);
        }
        this.eventIndex.update(this.runtimes, this.profiles.accounts);
    }

    get primaryId() {
        return this.profiles.primary;
    }
    get primary() {
        return this.primaryId ? this.calendar(this.primaryId) : this.empty;
    }
    get events() {
        return this.eventIndex.events;
    }

    get syncState(): { sync: SyncState; accountId?: string } {
        return aggregateSync(this.runtimes, this.primary, this.primaryId);
    }

    summaries(anonymous = false): AccountSummary[] {
        return this.profiles.accounts.map((profile, index) => {
            const service = this.calendar(profile.id);
            const label = anonymous ? String(index + 1) : undefined;
            const summary = profileSummary(profile, service.sync, label);
            const revision = this.ownerRevisions.get(service);
            if (!anonymous && revision) summary.ownerRevision = revision;
            return summary;
        });
    }

    profile(id: unknown): SavedAccount {
        const profile = this.profiles.accounts.find((entry) => entry.id === id);
        if (!profile) throw new Error('Аккаунт не найден');
        return profile;
    }

    calendar(id: string): CalendarService {
        const runtime = this.runtimes.get(id);
        if (!runtime) throw new Error('Аккаунт не найден');
        return runtime;
    }

    has(id: string) {
        return this.runtimes.has(id);
    }

    target(id: string) {
        return this.eventIndex.target(id);
    }

    sourceId(id: string) {
        return this.eventIndex.sourceId(id);
    }

    noteIds() {
        return this.eventIndex.noteIds();
    }

    start() {
        this.running = true;
        for (const service of this.runtimes.values()) service.start();
    }

    stop() {
        this.running = false;
        this.empty.stop();
        for (const service of this.runtimes.values()) service.stop();
    }

    async syncNow(reason: 'auto' | 'manual' | 'popup') {
        await Promise.allSettled(
            [...this.runtimes.values()].map((service) => service.syncNow(reason)),
        );
    }

    add(raw: unknown) {
        this.finishRemovals();
        const { profile, password } = prepareAccount(this.profiles, raw);
        const { id } = profile;
        // Write the profile before accepting a secret. A crash here leaves a manual profile that can
        // be completed in Settings, and an unconfigured manual profile never falls back to Windows.
        this.commit({
            ...this.profiles,
            primary: this.primaryId ?? id,
            accounts: [...this.profiles.accounts, profile],
        });
        try {
            if (password)
                profile.settings.hasPassword = writeAccountPassword(id, profile.settings, password);
        } finally {
            const service = this.attach(profile);
            this.revision += 1;
            if (this.running) service.start();
            this.changed();
        }
        return id;
    }

    rename(id: unknown, label: unknown, color: unknown) {
        const profile = this.profile(id);
        this.replaceProfile({ ...profile, label: accountLabel(label), color: accountColor(color) });
        this.changed();
    }

    setPrimary(id: unknown) {
        const profile = this.profile(id);
        this.commit({ ...this.profiles, primary: profile.id });
        this.changed();
    }

    setVisible(id: unknown, visible: unknown) {
        if (typeof visible !== 'boolean') throw new TypeError('Недопустимый фильтр');
        this.replaceProfile({ ...this.profile(id), visible });
        this.changed();
    }

    showAll() {
        this.commit({
            ...this.profiles,
            accounts: this.profiles.accounts.map((profile) => ({ ...profile, visible: true })),
        });
        this.changed();
    }

    remove(id: unknown) {
        const profile = this.profile(id);
        const accounts = this.profiles.accounts.filter((entry) => entry !== profile);
        this.commit({
            ...this.profiles,
            accounts,
            primary: this.primaryId === profile.id ? accounts[0]?.id : this.primaryId,
            deleting: [...this.profiles.deleting, profile],
        });
        const service = this.calendar(profile.id);
        service.stop();
        service.removeAllListeners();
        this.runtimes.delete(profile.id);
        this.revision += 1;
        this.eventIndex.update(this.runtimes, this.profiles.accounts);
        this.emit('removed', profile.id, accountOwner(profile.settings));
        this.emit('changed');
        if (!this.finishRemovals())
            throw new Error('Аккаунт отключён. Очистка данных будет повторена при перезапуске');
    }

    private finishRemovals() {
        return finishRemovals(this.profiles, this.global, (next) => this.commit(next));
    }

    private commit(profiles: AccountProfiles) {
        writeAccountProfiles(profiles);
        this.profiles = profiles;
    }

    private replaceProfile(profile: SavedAccount, shared = this.profiles.shared) {
        this.commit({
            ...this.profiles,
            shared,
            accounts: this.profiles.accounts.map((entry) =>
                entry.id === profile.id ? profile : entry,
            ),
        });
    }

    finishConferenceCleanup(id: string) {
        return cleanConference(this.profile(id), (next) => this.replaceProfile(next));
    }
    private saveProfileSettings(id: string | undefined, next: AppSettings, password?: string) {
        const shared = { ...next, account: emptyAccountSettings() };
        const sharedChanged = JSON.stringify(this.global) !== JSON.stringify(shared);
        const saved = id ? this.profile(id) : undefined;
        if (
            saved &&
            (password !== undefined ||
                JSON.stringify(saved.settings) !== JSON.stringify(next.account))
        ) {
            const profile = { ...saved, settings: next.account };
            if (accountOwner(saved.settings) !== accountOwner(next.account))
                profile.conferenceCleanupPending = true;
            if (password !== undefined)
                profile.passwordFile = stageAccountPassword(saved, next.account, password);
            // The registry selects the credential only when the profile and shared settings commit together.
            this.replaceProfile(profile, shared);
            if (password !== undefined) prunePasswords(profile, this.profiles.legacyPending);
            this.finishConferenceCleanup(profile.id);
        } else if (sharedChanged) {
            this.commit({ ...this.profiles, shared });
        }
        if (!sharedChanged) return;
        this.global = shared;
        for (const calendar of this.runtimes.values()) calendar.setSharedSettings(shared);
        if (id) this.empty.setSharedSettings(shared);
    }

    private createService(profile?: SavedAccount) {
        const id = profile?.id;
        const settings = { ...this.global, account: profile?.settings ?? emptyAccountSettings() };
        return new CalendarService(
            false,
            this.isOnline,
            calendarProfileStorage(settings, id, () => this.profiles.legacyPending === true, {
                saveSettings: (next, password) => this.saveProfileSettings(id, next, password),
                loadPassword: (account) =>
                    id ? readAccountPassword(this.profile(id), account) : undefined,
                validateConnection: id
                    ? (account) => this.validateConnection(id, account)
                    : undefined,
            }),
        );
    }

    private validateConnection(id: string, settings: AppSettings['account']) {
        validateConnection(this.profiles, this.profile(id), settings);
    }

    private attach(profile: SavedAccount) {
        const service = this.createService(profile);
        this.runtimes.set(profile.id, service);
        service.on('changed', () => this.changed());
        service.on('settings', (before, after) => this.emit('settings', before, after));
        service.on('accountChanged', (previousOwner: string) => {
            this.revision += 1;
            if (previousOwner !== accountOwner(service.settings.account)) {
                this.ownerRevisions.set(service, this.revision);
                this.emit('ownerChanged', profile.id, previousOwner);
            }
            this.emit('accountChanged', profile.id);
        });
        for (const event of ['cacheCleared', 'synced'])
            service.on(event, () => this.emit(event, profile.id));
        service.on('changes', (changes: EventChange[]) => {
            this.eventIndex.update(this.runtimes, this.profiles.accounts);
            this.emit('changes', this.eventIndex.projectChanges(profile.id, changes));
        });
        return service;
    }

    private changed() {
        this.eventIndex.update(this.runtimes, this.profiles.accounts);
        this.emit('changed');
    }

    availability(selected: CalendarService, request: AvailabilityRequest, check?: () => void) {
        return combinedAvailability(selected, [...this.runtimes.values()], request, check);
    }
}
