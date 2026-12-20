/** Version-only state: no release body, URLs, calendar or account fields cross this boundary. */
export interface UpdateNoticeState {
    enabled: boolean;
    availableVersion?: string;
    /** A manual offer is visible in Settings only, including after the window is reopened. */
    manualVersion?: string;
    /** True for an installed Windows copy that can download and install the update itself. */
    canInstall?: boolean;
    /** Download progress of the built-in updater; absent while it cannot replace the running copy. */
    install?: UpdateInstallState;
}
/** Built-in download of the installer for the installed Windows copy only. */
export interface UpdateInstallState {
    phase: 'downloading' | 'downloaded' | 'error';
    /** Download completion from 0 to 100. */
    percent: number;
    version: string;
}
export interface UpdateNoticeApi {
    setUpdateNotifications(enabled: boolean): Promise<void>;
    deferUpdate(version: string, skip: boolean): Promise<void>;
    downloadUpdate(version: string): Promise<void>;
    installUpdate(version: string): Promise<void>;
}
export const UPDATE_CHECK_INTERVAL = 24 * 60 * 60_000;
const STABLE_VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
export interface UpdatePreferences {
    enabled: boolean;
    lastAttempt: number;
    notifiedVersion?: string;
    skippedVersion?: string;
    snoozedVersion?: string;
    snoozeUntil: number;
}
export function updatePreferences(raw?: unknown): UpdatePreferences {
    const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const version = (v: unknown) =>
        typeof v === 'string' && STABLE_VERSION.test(v) ? v : undefined;
    const stamp = (v: unknown) =>
        typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0;
    return {
        enabled: raw === undefined || r.enabled === true,
        lastAttempt: stamp(r.lastAttempt),
        notifiedVersion: version(r.notifiedVersion),
        skippedVersion: version(r.skippedVersion),
        snoozedVersion: version(r.snoozedVersion),
        snoozeUntil: stamp(r.snoozeUntil),
    };
}

export const DOWNLOAD_FAILED = 'Не удалось скачать обновление. Попробуйте позже';
