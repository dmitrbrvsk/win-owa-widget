import { type UpdateCheckResult } from '../shared/types';
import {
    UPDATE_CHECK_INTERVAL,
    type UpdateNoticeState,
    type UpdatePreferences,
} from '../shared/update-notice';

import { ReleaseUnavailable } from './release-unavailable';

interface Dependencies {
    check: () => Promise<UpdateCheckResult>;
    save: (prefs: UpdatePreferences) => void;
    changed: () => void;
    notify: (version: string, onShown: () => void) => void;
    dismiss: () => void;
}
const POLL_INTERVAL = 60_000;

/** App-wide version checks. No calendar or account is passed to this controller. */
export class UpdateNotifications {
    private timer?: ReturnType<typeof setInterval>;
    private pending?: Promise<UpdateCheckResult>;
    private available?: string;
    private checked?: string;
    private requested?: string;
    private manual = false;
    private pendingManual = false;
    private needsRecheck = false;
    private attempt?: { version: string; at: number };

    constructor(
        private prefs: UpdatePreferences,
        private readonly deps: Dependencies,
    ) {}

    state(now = Date.now()): UpdateNoticeState {
        const version = this.available;
        const hidden =
            version === this.prefs.skippedVersion ||
            (version === this.prefs.snoozedVersion && now < this.prefs.snoozeUntil);
        return {
            enabled: this.prefs.enabled,
            ...(this.needsRecheck && this.requested ? { needsRecheck: true } : {}),
            availableVersion: this.prefs.enabled && !hidden ? version : undefined,
        };
    }

    private save(prefs: UpdatePreferences) {
        this.deps.save(prefs);
        this.prefs = prefs;
    }

    setEnabled(enabled: boolean) {
        if (enabled === this.prefs.enabled) return;
        this.save({ ...this.prefs, enabled });
        if (!enabled) {
            this.available = undefined;
            this.attempt = undefined;
            this.deps.dismiss();
        }
        this.deps.changed();
        if (enabled && this.timer) void this.tick();
    }

    start() {
        if (this.timer) return;
        this.timer = setInterval(() => {
            void this.tick();
        }, POLL_INTERVAL);
        void this.tick();
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = undefined;
        this.attempt = undefined;
    }

    check(manual = true): Promise<UpdateCheckResult> {
        if (!this.pending || manual) this.pendingManual = manual;
        if (this.pending) return this.pending;
        this.pending = this.deps
            .check()
            .then((result) => {
                this.needsRecheck = false;
                this.manual = this.pendingManual;
                this.checked = result.status === 'available' ? result.latestVersion : undefined;
                if (this.requested !== this.checked) this.requested = undefined;
                this.available =
                    result.status === 'available' && this.prefs.enabled
                        ? result.latestVersion
                        : undefined;
                this.deps.changed();
                return result;
            })
            .catch((error: unknown) => {
                // Keep only an explicit download visible while offline. The old offer can
                // still open its known release page but cannot authorize a download or install.
                if (error instanceof ReleaseUnavailable && this.requested) {
                    this.needsRecheck = true;
                    this.attempt = undefined;
                    this.deps.dismiss();
                    this.deps.changed();
                } else this.invalidate();
                throw error;
            })
            .finally(() => {
                this.pending = undefined;
            });
        return this.pending;
    }

    /** An in-flight request may have read the release before the user confirmed. */
    async recheckForInstall(version: unknown) {
        if (this.pending) await this.pending;
        if (this.confirmed(version)) await this.check();
    }

    /** Verification may overlap with another window refreshing the release. */
    async settleCheck() {
        // A failure has already revoked permission via confirmed() and reached its caller.
        while (this.pending) {
            // eslint-disable-next-line no-await-in-loop -- A second request can start as soon as the first one resolves.
            await this.pending.catch(() => {});
        }
    }

    confirmed(version: unknown): version is string {
        return !this.needsRecheck && this.matches(version);
    }

    /** An explicit download remains in Settings even if automatic notices are switched off. */
    keepDownload(version: string) {
        this.requested = version;
    }

    invalidate() {
        this.needsRecheck = false;
        this.checked = undefined;
        this.available = undefined;
        this.requested = undefined;
        this.attempt = undefined;
        this.deps.dismiss();
        this.deps.changed();
    }

    /** Retain only a user-requested offer when notifications are off. */
    lastChecked(): string | undefined {
        return this.manual ? this.checked : this.requested;
    }

    async tick(now = Date.now()) {
        if (!this.timer || !this.prefs.enabled || this.pending) return;
        try {
            const last = this.prefs.lastAttempt;
            if (!last || now < last || now - last >= UPDATE_CHECK_INTERVAL) {
                // Persist the attempt before network I/O; restarts and failed VPN checks cannot hammer GitHub.
                this.save({ ...this.prefs, lastAttempt: now });
                await this.check(false);
            }
            if (!this.timer || !this.prefs.enabled) return;
            const version = this.state(now).availableVersion;
            if (!version || this.needsRecheck || version === this.prefs.notifiedVersion) return;
            // The minute timer must not flood the OS when a toast fails or never reports a result.
            const lastToast = this.attempt;
            if (
                lastToast?.version === version &&
                now >= lastToast.at &&
                now - lastToast.at < UPDATE_CHECK_INTERVAL
            )
                return;
            const attempt = { version, at: now };
            this.attempt = attempt;
            this.deps.notify(version, () => {
                if (this.attempt !== attempt || !this.matches(version)) return;
                this.save({ ...this.prefs, notifiedVersion: version });
            });
        } catch {
            // A failed scheduled check is silent. Manual checks retain their error UI.
        }
    }

    defer(version: unknown, skip: unknown, now = Date.now()) {
        if (
            typeof skip !== 'boolean' ||
            typeof version !== 'string' ||
            version !== this.state(now).availableVersion
        )
            return;
        this.save({
            ...this.prefs,
            ...(skip
                ? { skippedVersion: version }
                : {
                      snoozedVersion: version,
                      snoozeUntil: now + UPDATE_CHECK_INTERVAL,
                      notifiedVersion: undefined,
                  }),
        });
        this.manual = false;
        this.pendingManual = false;
        if (this.needsRecheck) {
            this.invalidate();
            return;
        }
        this.requested = undefined;
        this.attempt = undefined;
        this.deps.dismiss();
        this.deps.changed();
    }

    matches(version: unknown): version is string {
        return (
            typeof version === 'string' &&
            (version === this.state().availableVersion || version === this.lastChecked())
        );
    }
}
