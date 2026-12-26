import { participantGroupAccount } from '../shared/participant-groups';
import { checkServerUrl, serverKey, serverUrlError } from '../shared/server-url';
import {
    type AppSettings,
    type CertInfo,
    type SaveResult,
    type SettingsUpdate,
} from '../shared/types';
import { sanitizeUpdate } from '../shared/validate';

import { type CalendarRuntime } from './calendar-runtime';
import { type CertificateApproval } from './certificate-consent';
import { log } from './log';
import { clearEventCache, savePassword } from './store';

export class CalendarSettings {
    constructor(private readonly runtime: CalendarRuntime) {}
    /**
     * The server a settings update would switch to, or null when it stays the same. Switching is
     * what points the password and the Windows identity at a new place, so the caller asks the
     * person to confirm it in a native dialog first.
     */
    serverChangeOf(update: unknown): string | null {
        if (this.runtime.demo) return null;
        const next = serverKey(
            sanitizeUpdate(update, this.runtime.settings).settings.account.serverUrl,
        );
        return next && next !== serverKey(this.runtime.settings.account.serverUrl) ? next : null;
    }

    async applySettings(
        update: SettingsUpdate,
        confirmRetry?: () => Promise<boolean>,
    ): Promise<SaveResult> {
        const prev = this.runtime.settings;
        const { generation } = this.runtime;
        const clean = this.validatedUpdate(update, prev);
        const { account } = clean.settings;
        const credentialsChanged =
            clean.password !== undefined ||
            JSON.stringify({ ...prev.account, hasPassword: 0 }) !==
                JSON.stringify({ ...account, hasPassword: 0 });
        const retryApproved = credentialsChanged
            ? await this.runtime.authorizeAuthenticationRetry(confirmRetry)
            : false;
        this.runtime.assertGeneration(generation);
        const previousOwner = participantGroupAccount(prev.account);
        const ownerChanged =
            !!this.runtime.profile && participantGroupAccount(account) !== previousOwner;
        const password = clean.password ?? (ownerChanged ? '' : undefined);
        this.runtime.profile?.validateConnection?.(account);
        const credentials = this.prepareCredentials(account, password, prev.account);
        const passwordRemoved =
            credentials.passwordRemoved || (ownerChanged && prev.account.hasPassword && !password);
        const next = { ...clean.settings, account: credentials.account };
        this.runtime.persistSettings(next, password);
        this.runtime.settings = next;
        if (retryApproved || ownerChanged) this.runtime.authLatched = false;

        const accountChanged =
            clean.password !== undefined ||
            JSON.stringify({ ...prev.account, hasPassword: 0 }) !==
                JSON.stringify({ ...this.runtime.settings.account, hasPassword: 0 });
        if (accountChanged) {
            this.runtime.scheduler.connectionChanged(
                serverKey(account.serverUrl) !== serverKey(prev.account.serverUrl),
            );
            this.runtime.local.load(participantGroupAccount(this.runtime.settings.account));
            this.runtime.lastDiagnostics = undefined;
            this.runtime.events = [];
            try {
                if (this.runtime.profile) this.runtime.profile.clearCache();
                else clearEventCache();
            } catch {
                log.warn(
                    'cache: could not remove the old account cache; owner check still applies',
                );
            }
            this.runtime.sync = {
                phase: this.runtime.settings.account.serverUrl ? 'idle' : 'notConfigured',
            };
            this.runtime.emit('cacheCleared');
            this.runtime.rebuildClient();
            this.runtime.emit('accountChanged', previousOwner);
            void this.runtime.syncNow('manual');
        }
        if (prev.syncIntervalMinutes !== this.runtime.settings.syncIntervalMinutes)
            this.runtime.scheduler.intervalChanged();
        this.runtime.emit('settings', prev, this.runtime.settings);
        this.runtime.emit('changed');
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
            if (this.runtime.profile && account.useWindowsAuth && password)
                throw new Error('Этот аккаунт использует вход Windows');
            hasPassword = this.runtime.profile
                ? Boolean(password)
                : savePassword(password || undefined, key) && !!password;
        } else if (!this.runtime.profile && hasPassword && key !== serverKey(previous.serverUrl)) {
            savePassword(undefined, key);
            hasPassword = false;
            passwordRemoved = true;
        }
        return {
            passwordRemoved,
            account: {
                ...account,
                hasPassword,
                useWindowsAuth: this.runtime.profile
                    ? account.useWindowsAuth
                    : !account.username || !hasPassword,
            },
        };
    }

    /** The certificate a trust prompt may show: the one a server presented and Windows rejected. */
    pendingCertificate(): CertInfo | undefined {
        return this.runtime.untrusted;
    }

    /**
     * Consume native approval without yielding: the account, host and fingerprint must still match
     * the certificate shown in the dialog, even if another task ran after the helper returned.
     */
    async trustCertificate(approval: CertificateApproval) {
        const pending = this.runtime.untrusted;
        if (
            approval.accountRevision !== this.runtime.generation ||
            pending?.host !== approval.host ||
            pending.fingerprint !== approval.fingerprint
        )
            throw new Error('Сертификат изменился — обновите календарь и повторите');
        this.saveCertificate(pending);
        log.info(`certificate pinned for ${pending.host}: ${pending.fingerprint}`);
        void this.runtime.syncNow('manual');
    }

    private saveCertificate(cert?: CertInfo) {
        const next = {
            ...this.runtime.settings,
            account: {
                ...this.runtime.settings.account,
                trustedCertFingerprint: cert?.fingerprint,
                trustedCertHost: cert?.host,
            },
        };
        this.runtime.persistSettings(next);
        this.runtime.settings = next;
        this.runtime.rebuildClient();
        this.runtime.emit('changed');
    }

    forgetCertificate() {
        if (!this.runtime.settings.account.trustedCertFingerprint) return;
        const { trustedCertHost } = this.runtime.settings.account;
        this.saveCertificate();
        log.info(`certificate pin removed for ${trustedCertHost}`);
        this.runtime.scheduler.schedule();
    }
    private validatedUpdate(update: SettingsUpdate, prev: AppSettings) {
        // Whatever the renderer sent is rebuilt field by field: types, enums and ranges are enforced here.
        // The certificate pin and hasPassword are copied from the current state, never from the page.
        const clean = sanitizeUpdate(update, prev);
        if (this.runtime.profile)
            clean.settings.account = this.runtime.editedAccount(clean.settings.account);
        if (clean.settings.account.serverUrl) {
            const check = checkServerUrl(clean.settings.account.serverUrl);
            if (!check.ok) throw new Error(serverUrlError(check));
            clean.settings.account.serverUrl = check.url.replace(/^https:\/\//, '');
        }
        return clean;
    }
}
