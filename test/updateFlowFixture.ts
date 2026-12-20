// Update actions through IPC. No real network, Windows processes or installed files.
import { type IpcMainInvokeEvent } from 'electron';
import { EventEmitter } from 'node:events';
import { beforeEach, vi } from 'vitest';

import { createAppUpdates } from '../src/main/appUpdates';
import { SoftwareUpdater } from '../src/main/softwareUpdate';
import { registerUpdateIpc } from '../src/main/updateIpc';
import { UpdateFailure } from '../src/shared/updateNotice';
import { RELEASES_PAGE } from '../src/shared/updates';

const feed = vi.hoisted(() => ({
    version: '1.13.0',
    id: 1,
    open: vi.fn(),
    http: 200,
    pending: undefined as Promise<void> | undefined,
}));
vi.mock('electron', () => ({
    session: { fromPartition: () => ({ allowNTLMCredentialsForDomains() {} }) },
    shell: { openExternal: feed.open },
    net: {
        request: () => {
            // eslint-disable-next-line unicorn/prefer-event-target -- Electron requests use Node events.
            const req = Object.assign(new EventEmitter(), {
                setHeader() {},
                abort() {},
                async end() {
                    if (feed.pending) await feed.pending;
                    // eslint-disable-next-line unicorn/prefer-event-target -- Electron responses use Node events.
                    const response = Object.assign(new EventEmitter(), { statusCode: feed.http });
                    const release = {
                        id: feed.id,
                        tag_name: `v${feed.version}`,
                        html_url: `${RELEASES_PAGE}/tag/v${feed.version}`,
                        draft: false,
                        prerelease: false,
                        assets: [
                            {
                                id: feed.id,
                                name: `OWA-Widget-Setup-${feed.version}${process.arch === 'arm64' ? '-arm64' : ''}.exe`,
                                digest: `sha256:${String(feed.id).repeat(64)}`,
                            },
                        ],
                    };
                    req.emit('response', response);
                    response.emit('data', Buffer.from(JSON.stringify(release)));
                    response.emit('end');
                },
            });
            return req;
        },
    },
}));
vi.mock('../src/main/updatePreferenceStore', () => ({
    saveUpdatePreferences: vi.fn(),
    loadUpdatePreferences: () => ({ enabled: true, lastAttempt: 0, snoozeUntil: 0 }),
}));
vi.mock('../src/main/toasts', () => ({ dismissToastGroup: vi.fn(), showToast: vi.fn() }));

beforeEach(() => {
    feed.version = '1.13.0';
    feed.id = 1;
    feed.http = 200;
    feed.pending = undefined;
    feed.open.mockClear();
});
function fixture(demo = false, demoVersion?: string) {
    const started: number[] = [];
    let cached = 0;
    const download = vi.fn(async () => {
        cached = feed.id;
    });
    const verify = vi.fn(async (digest: string | undefined) => {
        if (digest !== String(cached).repeat(64)) throw new UpdateFailure('replaced');
    });
    const discard = vi.fn(async () => {});
    const installer = new SoftwareUpdater(
        {
            download,
            verify,
            discard,
            install: () => started.push(cached),
            onProgress: () => () => {},
            onError: () => () => {},
        },
        () => {},
    );
    const updates = createAppUpdates({
        demo,
        demoVersion,
        currentVersion: '1.12.0',
        language: () => 'en',
        changed: () => {},
        openFailed: () => {},
        isSettingsSender: () => true,
        installer,
    });
    const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
    const confirm = vi.fn(async () => 1);
    registerUpdateIpc({
        updates,
        handle: (key, fn) =>
            handlers.set(key, fn as (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown),
        parent: vi.fn<() => undefined>(),
        askNative: confirm,
    });
    const invoke = async (name: string, ...args: unknown[]) =>
        handlers.get(name)!({} as IpcMainInvokeEvent, ...args);
    return { updates, started, verify, download, installer, confirm, invoke, discard };
}

export { feed, fixture };
