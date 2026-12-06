import { OwaError } from './owa/errors';

const NETWORK_CHECK_MS = 15_000;
const MAX_BACKOFF_MS = 30 * 60_000;

interface SyncSchedulerOptions {
    interval: () => number;
    online: () => boolean;
    canSchedule: () => boolean;
    sync: () => Promise<void>;
    offline: () => void;
}

function isTransient(error: unknown): boolean {
    if (!(error instanceof OwaError)) return false;
    return (
        error.kind === 'network' ||
        (error.kind === 'server' &&
            (error.status === 429 ||
                (error.status ?? 0) >= 500 ||
                error.detail === 'ErrorServerBusy'))
    );
}

export class SyncScheduler {
    private active = false;
    private timer?: NodeJS.Timeout;
    private offline = false;
    private failures = 0;
    private nextSyncAt = 0;
    private retryAt = 0;

    constructor(private readonly options: SyncSchedulerOptions) {}

    start() {
        if (this.active) return;
        this.active = true;
        void this.options.sync();
    }

    stop() {
        this.active = false;
        this.cancelTimer();
    }

    private cancelTimer() {
        if (this.timer) clearTimeout(this.timer);
        this.timer = undefined;
    }

    allowSync(): boolean {
        if (!this.options.online()) {
            this.markOffline();
            this.schedule();
            return false;
        }
        if (this.offline) this.nextSyncAt = Date.now();
        this.offline = false;
        if (Date.now() < this.retryAt) {
            this.schedule();
            return false;
        }
        this.cancelTimer();
        return true;
    }

    complete(error: unknown) {
        this.failures = isTransient(error) ? Math.min(this.failures + 1, 5) : 0;
        this.retryAt = error instanceof OwaError ? (error.retryAt ?? 0) : 0;
        this.intervalChanged();
    }

    connectionChanged(newServer: boolean) {
        this.failures = 0;
        if (newServer) this.retryAt = 0;
        this.nextSyncAt = Date.now();
    }

    intervalChanged() {
        const normal = this.options.interval();
        const backoff = Math.min(normal * 2 ** this.failures, MAX_BACKOFF_MS);
        this.nextSyncAt = Date.now() + Math.max(normal, backoff);
        this.schedule();
    }

    schedule() {
        this.cancelTimer();
        if (!this.active || !this.options.canSchedule()) return;
        const remaining = Math.max(this.nextSyncAt, this.retryAt) - Date.now();
        const delay = this.offline
            ? NETWORK_CHECK_MS
            : Math.min(NETWORK_CHECK_MS, Math.max(0, remaining));
        this.timer = setTimeout(() => this.tick(), delay);
    }

    private markOffline() {
        if (this.offline) return;
        this.offline = true;
        this.options.offline();
    }

    private tick() {
        if (!this.options.canSchedule()) return;
        if (!this.options.online()) {
            this.markOffline();
            this.schedule();
            return;
        }
        if (this.offline) this.nextSyncAt = Date.now();
        this.offline = false;
        if (Date.now() >= Math.max(this.nextSyncAt, this.retryAt)) void this.options.sync();
        else this.schedule();
    }
}
