import { type UpdateCheckResult } from '../shared/types';
import {
    UPDATE_CHECK_INTERVAL,
    type UpdateNoticeState,
    type UpdatePreferences,
} from '../shared/updateNotice';

interface Dependencies {
    check: () => Promise<UpdateCheckResult>;
    save: (prefs: UpdatePreferences) => void;
    changed: () => void;
    notify: (version: string) => void;
    dismiss: () => void;
}
const POLL_INTERVAL = 60_000;

/** App-wide, opt-in version checks. No calendar or account is passed to this controller. */
export class UpdateNotifications {
    private timer?: ReturnType<typeof setInterval>;
    private pending?: Promise<UpdateCheckResult>;
    private available?: string;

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
    }

    check(): Promise<UpdateCheckResult> {
        if (this.pending) return this.pending;
        this.pending = this.deps
            .check()
            .then((result) => {
                this.available =
                    result.status === 'available' && this.prefs.enabled
                        ? result.latestVersion
                        : undefined;
                this.deps.changed();
                return result;
            })
            .catch((error: unknown) => {
                this.available = undefined;
                this.deps.changed();
                throw error;
            })
            .finally(() => {
                this.pending = undefined;
            });
        return this.pending;
    }

    async tick(now = Date.now()) {
        if (!this.timer || !this.prefs.enabled || this.pending) return;
        try {
            const last = this.prefs.lastAttempt;
            if (!last || now < last || now - last >= UPDATE_CHECK_INTERVAL) {
                // Persist the attempt before network I/O; restarts and failed VPN checks cannot hammer GitHub.
                this.save({ ...this.prefs, lastAttempt: now });
                await this.check();
            }
            if (!this.timer || !this.prefs.enabled) return;
            const version = this.state(now).availableVersion;
            if (!version || version === this.prefs.notifiedVersion) return;
            this.save({ ...this.prefs, notifiedVersion: version });
            this.deps.changed();
            this.deps.notify(version);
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
        this.deps.dismiss();
        this.deps.changed();
    }

    matches(version: unknown): boolean {
        return typeof version === 'string' && version === this.state().availableVersion;
    }
}
