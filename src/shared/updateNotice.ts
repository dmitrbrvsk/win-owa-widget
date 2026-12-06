/** Version-only state: no release body, URLs, calendar or account fields cross this boundary. */
export interface UpdateNoticeState {
    enabled: boolean;
    availableVersion?: string;
}
export interface UpdateNoticeApi {
    setUpdateNotifications(enabled: boolean): Promise<void>;
    deferUpdate(version: string, skip: boolean): Promise<void>;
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
