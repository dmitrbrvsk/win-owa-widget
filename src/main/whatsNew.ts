import { type IpcMainInvokeEvent, type WebContents } from 'electron';
import nodePath from 'node:path';

import { compareVersions, NEWS_IPC, releaseVersion, type WhatsNewState } from '../shared/whatsNew';

import { profileDir, readBounded, writeAtomic } from './profileStorage';
import { readInitialVersion, rememberInitialVersion } from './profileVersion';

function file() {
    return nodePath.join(profileDir(), 'whats-new.json');
}

/** Missing means an older build or fresh install. Never overwrite an unreadable opt-out. */
function readState(): WhatsNewState | undefined | null {
    try {
        const raw = JSON.parse(
            readBounded(file(), 1024).toString('utf8'),
        ) as Partial<WhatsNewState>;
        const { enabled, latest, pending } = raw;
        if (typeof enabled !== 'boolean' || !releaseVersion(latest) || typeof pending !== 'boolean')
            return null;
        return { enabled, latest, pending: enabled && pending };
    } catch (error) {
        return error instanceof Error && 'code' in error && error.code === 'ENOENT'
            ? undefined
            : null;
    }
}

export function createNews(
    version: string,
    firstRun: boolean,
    ephemeral: boolean,
    changed: () => void,
) {
    const localOnly = ephemeral || !releaseVersion(version);
    const saved = localOnly ? undefined : readState();
    const initial =
        !localOnly && !firstRun && saved === undefined ? readInitialVersion() : undefined;
    const previous = initial ? { enabled: true, latest: initial, pending: false } : saved;
    const enabled = previous !== null && (previous?.enabled ?? true);
    let state: WhatsNewState =
        previous && compareVersions(version, previous.latest) <= 0
            ? previous
            : { enabled, latest: version, pending: enabled && !firstRun && !localOnly };

    function persist(next: WhatsNewState) {
        if (localOnly) return;
        if (saved === null)
            throw new Error('Не удалось прочитать настройки / Cannot read preferences');
        writeAtomic(file(), JSON.stringify(next));
        rememberInitialVersion();
    }
    if (saved !== null && saved !== state) {
        try {
            persist(state);
        } catch {
            rememberInitialVersion(initial ?? (firstRun ? version : undefined));
        }
    }
    function commit(next: WhatsNewState) {
        persist(next);
        state = next;
        changed();
    }
    return {
        state: () => state,
        dismiss(request: unknown) {
            if (request !== version || version !== state.latest || !state.pending) return;
            commit({ ...state, pending: false });
        },
        enable(value: unknown) {
            if (typeof value !== 'boolean') throw new TypeError('Invalid preference');
            if (value !== state.enabled) commit({ ...state, enabled: value, pending: false });
        },
    };
}

export function registerNewsIpc(
    handle: (channel: string, fn: (e: IpcMainInvokeEvent, value: unknown) => void) => void,
    news: ReturnType<typeof createNews>,
    owner: (sender: WebContents) => 'popup' | 'settings' | undefined,
) {
    handle(NEWS_IPC.setWhatsNew, (event, value) => {
        if (owner(event.sender) !== 'settings')
            throw new Error('Откройте настройки / Open Settings');
        news.enable(value);
    });
    handle(NEWS_IPC.dismissWhatsNew, (event, version) => {
        if (owner(event.sender) !== 'popup') throw new Error('Откройте виджет / Open the widget');
        news.dismiss(version);
    });
}
