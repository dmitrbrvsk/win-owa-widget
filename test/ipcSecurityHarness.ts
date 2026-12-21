// Real main IPC in an isolated VM: no profile reads, network, Electron windows or external browser.
import { buildSync } from 'esbuild';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { vi } from 'vitest';

import { type CalendarAccounts } from '../src/main/calendarAccounts';
import { type CalendarService } from '../src/main/calendarService';
import { type SnapshotMessage } from '../src/shared/snapshotTypes';
import { type CertInfo } from '../src/shared/types';

const require = createRequire(import.meta.url);
const root = nodePath.dirname(nodePath.dirname(fileURLToPath(import.meta.url)));
const bundle = buildSync({
    stdin: {
        loader: 'ts',
        contents: `${readFileSync(nodePath.join(root, 'src/main/index.ts'), 'utf8')}\nexport function auditFirstRun() { openWelcome(true); }\nexport function auditSnapshotUpdate() { return snapshotPublisher.capture(snapshotSource()); }\nexport function auditBoot(demo: boolean, profiles: boolean) { if (profiles) initializeCalendarRuntime(); else service = new CalendarService(demo); registerIpc(); return service; }\nexport function auditAccounts() { ensurePopup(); return accounts; }\nimport { OwaClient as AuditClient } from './owa/client';\nexport function auditCertificate(cert: unknown) { AuditClient.prototype.fetchCalendarView = async () => { const error = new OwaError('certificate', 'Synthetic certificate failure'); error.cert = cert; throw error; }; }`,
        resolveDir: nodePath.join(root, 'src/main'),
        sourcefile: 'audit-main.ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    write: false,
    // electron-updater uses Node's process internals; it is replaced by a stub in the sandbox below.
    external: ['electron', 'electron-updater'],
    logLevel: 'silent',
}).outputFiles[0].text;
export function ipcHarness(demo: boolean, profiles = false) {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const opened = vi.fn();
    const confirm = vi.fn<(...args: unknown[]) => Promise<{ response: number }>>(async () => ({
        response: 0,
    }));
    let requests = 0;
    const fs = {
        existsSync: () => false,
        readFileSync: () => {
            throw new Error('No real profile');
        },
        mkdirSync: () => {},
        appendFileSync: () => {},
        writeFileSync: () => {},
        renameSync: () => {},
        rmSync: () => {},
        statSync: () => ({ size: 0, isFile: () => true }),
    };
    const windows: TestWindow[] = [];
    // eslint-disable-next-line unicorn/prefer-event-target -- Electron's BrowserWindow uses EventEmitter.
    class TestWindow extends EventEmitter {
        route = '';
        webContents = {
            on: () => {},
            send: () => {},
            isDestroyed: () => this.isDestroyed(),
            window: this,
            mainFrame: { url: 'owa-widget://app/index.html#/popup' },
        };
        setAlwaysOnTop = vi.fn();
        isVisible = vi.fn<() => boolean>().mockReturnValue(false);
        private destroyed = false;
        constructor() {
            super();
            windows.push(this);
        }
        async loadURL(route: string) {
            this.route = route;
        }
        setMenu() {
            if (this.destroyed) throw new Error('Window already destroyed');
        }
        isDestroyed() {
            return this.destroyed;
        }
        close() {
            if (this.destroyed) throw new Error('Window already destroyed');
            this.destroyed = true;
            this.emit('closed');
        }
        static getAllWindows() {
            return [];
        }
        static fromWebContents(sender: { window?: TestWindow }) {
            return sender.window;
        }
    }
    const certificates = new Map<string, CertInfo>();
    const electron = {
        app: {
            isPackaged: true,
            getVersion: () => 'test',
            getPath: () => '/audit-profile',
            getLocale: () => 'en',
            setAppUserModelId: () => {},
            disableHardwareAcceleration: () => {},
            commandLine: { appendSwitch: () => {} },
            on: () => {},
            whenReady: () => new Promise(() => {}),
        },
        ipcMain: {
            handle: (key: string, fn: (...args: unknown[]) => unknown) => handlers.set(key, fn),
            on: () => {},
        },
        protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
        shell: { openExternal: opened },
        dialog: { showMessageBox: confirm },
        BrowserWindow: TestWindow,
        nativeTheme: { shouldUseDarkColors: false },
        screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1200 } }) },
        Notification: { isSupported: () => false },
        WebContentsView: function TestCertificateView() {
            // eslint-disable-next-line unicorn/prefer-event-target -- Mirror the Electron webContents event API.
            const webContents = Object.assign(new EventEmitter(), {
                isDestroyed: () => false,
                stop: () => {},
                close: () => webContents.emit('destroyed'),
                loadURL: async (url: string) => {
                    const cert = certificates.get(new URL(url).host);
                    if (cert)
                        webContents.emit(
                            'certificate-error',
                            { preventDefault: () => {} },
                            url,
                            'net::ERR_CERT_AUTHORITY_INVALID',
                            {
                                fingerprint: cert.fingerprint,
                                validExpiry: Date.parse(cert.validTo) / 1000,
                            },
                            () => {},
                            true,
                        );
                    throw new Error('Rejected handshake');
                },
            });
            return { webContents };
        },
        session: {
            fromPartition: () => ({
                clearAuthCache: async () => {},
                closeAllConnections: async () => {},
                clearStorageData: async () => {},
                setUserAgent: () => {},
                allowNTLMCredentialsForDomains: () => {},
                setCertificateVerifyProc: () => {},
                cookies: { get: async () => [] },
            }),
        },
        net: {
            isOnline: () => true,
            request: () => {
                // eslint-disable-next-line unicorn/prefer-event-target -- Electron network streams expose EventEmitter APIs; this fake must match them.
                const req = new EventEmitter() as EventEmitter & Record<string, unknown>;
                req.setHeader = () => {};
                req.write = () => {};
                req.abort = () => {};
                req.followRedirect = () => {};
                req.end = () =>
                    queueMicrotask(() => {
                        requests += 1;
                        // eslint-disable-next-line unicorn/prefer-event-target -- Electron network streams expose EventEmitter APIs; this fake must match them.
                        const res = new EventEmitter() as EventEmitter & {
                            statusCode: number;
                            headers: object;
                        };
                        res.statusCode = 401;
                        res.headers = {};
                        req.emit('response', res);
                        queueMicrotask(() => res.emit('end'));
                    });
                return req;
            },
        },
        safeStorage: { isEncryptionAvailable: () => false },
    };
    const mod = {
        exports: {} as {
            auditBoot: (demo: boolean, profiles: boolean) => CalendarService;
            auditFirstRun: () => void;
            auditAccounts: () => CalendarAccounts;
            auditSnapshotUpdate: () => SnapshotMessage;
            auditCertificate: (cert: CertInfo) => void;
        },
    };
    vm.runInNewContext(
        bundle,
        {
            module: mod,
            exports: mod.exports,
            require: (name: string): unknown => {
                if (name === 'electron') return electron;
                if (name === 'node:fs') return fs;
                if (name === 'electron-updater') {
                    // The real updater needs process internals the sandbox lacks; the tests never download.
                    const NsisUpdater = function NsisUpdater() {
                        return {
                            on: () => {},
                            off: () => {},
                            checkForUpdates: () => Promise.resolve(null),
                        };
                    };
                    return { NsisUpdater };
                }
                // eslint-disable-next-line import-x/no-dynamic-require -- VM delegates Node builtins to the real loader after replacing Electron and profile I/O.
                return require(name) as unknown;
            },
            __dirname: nodePath.join(root, 'dist/main'),
            __filename: nodePath.join(root, 'dist/main/index.js'),
            Buffer,
            URL,
            URLSearchParams,
            AbortController,
            AbortSignal,
            process: {
                platform: 'darwin',
                versions: process.versions,
                pid: process.pid,
                env: {},
                argv: ['audit'],
                on: () => {},
            },
            setTimeout,
            clearTimeout,
            setInterval,
            clearInterval,
            console,
            structuredClone,
        },
        { timeout: 5000 },
    );
    const service = mod.exports.auditBoot(demo, profiles);
    const frame = { url: 'owa-widget://app/index.html#/popup' };
    const event = {
        senderFrame: frame,
        sender: { mainFrame: frame, isDestroyed: () => false, send: () => {} },
    };
    const callFrom = async <T = unknown>(
        window: TestWindow | undefined,
        key: string,
        ...args: unknown[]
    ): Promise<T> =>
        (await handlers.get(`owa:${key}`)!(
            window
                ? { senderFrame: window.webContents.mainFrame, sender: window.webContents }
                : event,
            ...args,
        )) as T;
    const call = <T = unknown>(key: string, ...args: unknown[]) =>
        callFrom<T>(undefined, key, ...args);
    /** Enters or leaves privacy mode from a real app window (the settings window, opened once). */
    const setPrivacy = async (enabled: boolean) => {
        let settings = windows.find((win) => win.route.includes('#/settings'));
        if (!settings) {
            await call('openSettings');
            settings = windows.find((win) => win.route.includes('#/settings'));
        }
        if (!settings) throw new Error('Settings window did not open');
        return callFrom(settings, 'setPrivacyMode', enabled);
    };
    return {
        service,
        mockCalendar({
            client,
            ...overrides
        }: {
            client: object;
            createMeeting?: CalendarService['createMeeting'];
        }) {
            // The injected client belongs only to this harness's account.
            const runtime: unknown = Reflect.get(service, 'runtime');
            if (!runtime || typeof runtime !== 'object')
                throw new Error('Missing calendar runtime');
            Object.assign(runtime, { client });
            Object.assign(service, overrides);
        },
        accounts: profiles ? mod.exports.auditAccounts() : undefined,
        windows,
        call,
        callFrom,
        setPrivacy,
        opened,
        confirm,
        requests: () => requests,
        certificate(cert: CertInfo) {
            certificates.set(cert.host, cert);
            mod.exports.auditCertificate(cert);
        },
        snapshotUpdate: mod.exports.auditSnapshotUpdate,
        firstRun: mod.exports.auditFirstRun,
    };
}
