import { randomUUID } from 'node:crypto';

import { serverKey } from '../shared/server-url';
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
    const host = serverKey(serverUrl);
    return host && a.trustedCertHost?.toLowerCase() === host ? a.trustedCertFingerprint : undefined;
}

/**
 * Chromium caches certificate verdicts per session, including failures. Replacing the verifier,
 * closing sockets and clearing cookies do not invalidate them. Rotate both sessions together,
 * including when returning to an earlier policy, but reuse them for ordinary reconnects.
 */
export class CalendarSessions {
    private policy?: string;
    private partition = '';

    constructor(private readonly prefix: string) {}

    options(account: AccountSettings, serverUrl: string, purpose: 'sync' | 'test') {
        const trustedFingerprint = trustedFingerprintFor(account, serverUrl);
        const policy = JSON.stringify([serverKey(serverUrl), trustedFingerprint]);
        if (this.policy !== policy) {
            this.partition = `${this.prefix}-${randomUUID()}`;
            this.policy = policy;
        }
        return { partition: `${this.partition}-${purpose}`, trustedFingerprint };
    }
}

export function offlineSyncState(lastSuccess: string | undefined): SyncState {
    return { phase: 'error', lastSuccess, errorKind: 'network', error: 'Нет подключения к сети' };
}
