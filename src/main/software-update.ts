// State machine around the built-in Windows installer: download only on an explicit click,
// install only a file that was fully downloaded for the version the person confirmed.
// It has no Electron imports: the installer and callbacks are handed in, so the order is tested.
import { UpdateFailure, type UpdateInstallState } from '../shared/update-notice';

import { SlidingWindow } from './meeting-gate';

/** What the platform installer does. Production uses electron-updater; tests use a fake. */
export interface UpdateInstaller {
    /** Checks the release feed for this version and downloads its installer. */
    download(version: string): Promise<void>;
    /** Starts the downloaded installer in place of the running app. */
    install(): void;
    onProgress(listener: (percent: number) => void): () => void;
    verify(sha256: string | undefined): Promise<void>;
    /** Evict both disk and memory entries if a check supersedes an already verified file. */
    discard?(): Promise<void>;
    onError(listener: () => void): () => void;
}

const TEN_MIN_MS = 600_000;
/** A page that keeps asking cannot keep the download or the installer running. */
export const MAX_DOWNLOADS_PER_10_MIN = 3;

/** Only an NSIS install can replace itself: not a portable folder, a dev run or another OS. */
export function canSelfUpdate(
    platform: NodeJS.Platform,
    packaged: boolean,
    uninstallerPresent: boolean,
): boolean {
    return platform === 'win32' && packaged && uninstallerPresent;
}

function percentOf(value: number): number {
    return Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0;
}

export class SoftwareUpdater {
    private phase?: UpdateInstallState;
    private pending?: Promise<void>;
    private verifying = false;
    private readonly attempts = new SlidingWindow(MAX_DOWNLOADS_PER_10_MIN, TEN_MIN_MS);
    private readonly disposers: Array<() => void>;

    constructor(
        private readonly installer: UpdateInstaller | null,
        private readonly changed: () => void,
        private readonly now: () => number = () => Date.now(),
    ) {
        this.disposers = installer
            ? [
                  installer.onProgress((percent) => this.progress(percent)),
                  installer.onError(() => this.failed()),
              ]
            : [];
    }

    get supported(): boolean {
        return this.installer !== null;
    }

    /** Progress is shown only while the same version is still the offered one. */
    state(availableVersion?: string): UpdateInstallState | undefined {
        return this.phase?.version === availableVersion ? this.phase : undefined;
    }

    private set(next: UpdateInstallState | undefined) {
        this.phase = next;
        this.changed();
    }

    private progress(percent: number) {
        if (this.phase?.phase !== 'downloading') return;
        const clamped = percentOf(percent);
        if (clamped === this.phase.percent) return;
        this.set({ ...this.phase, percent: clamped });
    }

    private failed() {
        // Download failures are classified by the promise, including signature errors.
        if (!this.phase || this.phase.phase === 'downloading') return;
        this.set({ ...this.phase, phase: 'error' });
    }

    /** Starts (or joins) the download for an offered version. */
    download(version: unknown): Promise<void> {
        if (!this.installer)
            throw new Error('Автообновление доступно только для установленной версии');
        if (this.verifying)
            throw new Error('Проверяется загруженное обновление. Повторите попытку позже');
        if (typeof version !== 'string') throw new TypeError('Неизвестная версия обновления');
        if (this.phase?.version === version && this.phase.phase === 'downloaded') {
            return Promise.resolve();
        }
        if (this.pending) {
            if (this.phase?.version !== version)
                throw new Error('Уже загружается другая версия. Повторите попытку позже');
            return this.pending;
        }
        const now = this.now();
        if (!this.attempts.allows(now)) throw new Error('Повторите загрузку обновления позже');
        this.attempts.take(now);
        this.set({ phase: 'downloading', percent: 0, version });
        this.pending = this.installer
            .download(version)
            .then(() => {
                // Only completion of the verified download makes an installer eligible.
                if (this.phase?.version === version)
                    this.set({ ...this.phase, phase: 'downloaded', percent: 100 });
            })
            .catch((error: unknown) => {
                const failure = error instanceof UpdateFailure ? error : new UpdateFailure('error');
                if (this.phase?.version === version)
                    this.set(
                        failure.phase === 'changed'
                            ? undefined
                            : { ...this.phase, phase: failure.phase },
                    );
                throw failure;
            })
            .finally(() => {
                this.pending = undefined;
            });
        return this.pending;
    }

    /** Whether the downloaded installer can be started for this version right now. */
    ready(version: unknown): boolean {
        return (
            typeof version === 'string' &&
            this.phase?.version === version &&
            this.phase.phase === 'downloaded'
        );
    }

    async verify(
        version: unknown,
        currentDigest: () => string | undefined,
        settleCheck?: () => Promise<void>,
    ) {
        if (this.verifying || !this.installer || !this.ready(version))
            throw new Error('Обновление еще не загружено');
        this.verifying = true;
        try {
            const sha256 = currentDigest();
            await this.installer.verify(sha256);
            // Another window can complete a check while the file is being read.
            if (settleCheck) await settleCheck();
            if (currentDigest() !== sha256) {
                await this.installer.discard?.();
                throw new UpdateFailure('replaced');
            }
        } catch (error) {
            const failure = error instanceof UpdateFailure ? error : new UpdateFailure('signature');
            if (this.phase && this.ready(version))
                this.set({ ...this.phase, phase: failure.phase });
            throw failure;
        } finally {
            this.verifying = false;
        }
    }

    install(version: unknown) {
        if (this.verifying || !this.installer || !this.ready(version)) {
            throw new Error('Обновление еще не загружено');
        }
        this.installer.install();
    }

    stop() {
        for (const dispose of this.disposers.splice(0)) dispose();
    }
}
