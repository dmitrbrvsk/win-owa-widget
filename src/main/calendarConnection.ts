import { type AccountSettings, type SyncState } from '../shared/types';

import { OwaError } from './owa/errors';

export function describeSyncError(
    e: unknown,
): Pick<SyncState, 'error' | 'errorKind' | 'untrustedCert'> {
    if (e instanceof OwaError) {
        const kind = e.kind === 'loginHost' ? 'auth' : e.kind;
        return {
            error: e.message,
            errorKind: kind,
            untrustedCert: e.kind === 'certificate' ? e.cert : undefined,
        };
    }
    return { error: e instanceof Error ? e.message : String(e), errorKind: 'other' };
}

/** The pinned fingerprint applies to one host and port only. */
export function trustedFingerprintFor(a: AccountSettings, serverUrl: string): string | undefined {
    const host = hostOf(serverUrl);
    return a.trustedCertFingerprint && a.trustedCertHost?.toLowerCase() === host.toLowerCase()
        ? a.trustedCertFingerprint
        : undefined;
}

function hostOf(serverUrl: string): string {
    try {
        return new URL(
            /^https?:\/\//i.test(serverUrl) ? serverUrl : `https://${serverUrl}`,
        ).host.toLowerCase();
    } catch {
        return '';
    }
}

export function offlineSyncState(lastSuccess: string | undefined): SyncState {
    return { phase: 'error', lastSuccess, errorKind: 'network', error: 'Нет подключения к сети' };
}
