/** Version-only state: no release body, URLs, calendar or account fields cross this boundary. */
export interface UpdateNoticeState {
    enabled: boolean;
    availableVersion?: string;
    /** A manual offer is visible in Settings only, including after the window is reopened. */
    manualVersion?: string;
    /** True for an installed Windows copy that can download and install the update itself. */
    canInstall?: boolean;
    /** A transient check failed during a requested download. Recheck before installation. */
    needsRecheck?: boolean;
    /** Download progress of the built-in updater; absent while it cannot replace the running copy. */
    install?: UpdateInstallState;
}
/** Built-in download of the installer for the installed Windows copy only. */
export interface UpdateInstallState {
    phase: 'downloading' | 'downloaded' | 'error' | 'signature' | 'replaced' | 'changed';
    /** Download completion from 0 to 100. */
    percent: number;
    version: string;
}
export function canPostponeUpdate(version: string, install?: UpdateInstallState) {
    return (
        install?.version !== version ||
        (install.phase !== 'downloading' && install.phase !== 'downloaded')
    );
}

/** Known failures are rendered from the shared snapshot, not serialized Error messages. */
export type UpdateActionResult = void | { phase: Exclude<keyof typeof UPDATE_FAILURES, 'changed'> };
export interface UpdateNoticeApi {
    setUpdateNotifications(enabled: boolean): Promise<void>;
    deferUpdate(version: string, skip: boolean): Promise<void>;
    downloadUpdate(version: string): Promise<UpdateActionResult>;
    installUpdate(version: string): Promise<UpdateActionResult>;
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

// These failures are rendered from the shared state, including in other windows.
export const UPDATE_FAILURES = {
    error: 'Не удалось скачать обновление. Попробуйте позже',
    signature: 'Не удалось подтвердить подпись обновления',
    replaced: 'Не удалось подтвердить файл релиза. Скачайте обновление заново',
    changed: 'Вышла другая версия обновления. Проверьте обновления еще раз',
};

export class UpdateFailure extends Error {
    constructor(readonly phase: keyof typeof UPDATE_FAILURES) {
        super(UPDATE_FAILURES[phase]);
    }
}
