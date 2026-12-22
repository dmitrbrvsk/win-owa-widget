/* eslint-disable unicorn/prefer-event-target -- Electron windows, the app and tray implement Node EventEmitter. */
import { type Rectangle as Bounds } from 'electron';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, vi } from 'vitest';

import { IPC, RENDERER_READY_MESSAGE, type Snapshot } from '../src/shared/types';

// The main entry registers process listeners and timers, as it would in its own Electron process.
// Keep those listeners local, and all profile writes inside the disposable userData directory.
const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.doUnmock('../src/main/owa/client');
    vi.doUnmock('../src/main/toasts');
    vi.doUnmock('electron');
    vi.doUnmock('electron-updater');
});

type Handler = (...args: unknown[]) => unknown;
interface MenuItem {
    label?: string;
    enabled?: boolean;
    click?: () => void;
}

export async function bootWidget(
    demo = true,
    locale = 'en',
    services?: { client: object; notifications: object },
    smokePath = '',
) {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 11, 9, 0));
    const directory = mkdtempSync(nodePath.join(tmpdir(), 'widget-runtime-'));
    const processEvents = new EventEmitter();
    vi.stubGlobal('process', {
        ...process,
        env: {
            ...process.env,
            OWA_DEMO: demo ? '1' : '0',
            VITE_DEV_URL: '',
            OWA_POPUP_IDLE_MS: '500',
            OWA_E2E_AUTOCONFIRM: '0',
            OWA_SMOKE_SHOT: smokePath,
        },
        argv: ['node', 'widget'],
        platform: 'linux',
        on: processEvents.on.bind(processEvents),
    });
    const handlers = new Map<string, Handler>();
    const listeners = new Map<string, Handler>();
    const windows: WindowMock[] = [];
    const display = {
        bounds: { x: 0, y: 0, width: 1400, height: 940 },
        workArea: { x: 0, y: 0, width: 1400, height: 900 },
    };
    let started: Promise<void> | undefined;
    const app = Object.assign(new EventEmitter(), {
        isPackaged: false,
        getPath: () => directory,
        getAppPath: () => directory,
        getVersion: () => '1.14.0',
        getLocale: () => locale,
        isReady: () => !!started,
        commandLine: { appendSwitch: vi.fn() },
        setAppUserModelId: vi.fn(),
        disableHardwareAcceleration: vi.fn(),
        requestSingleInstanceLock: () => true,
        quit: vi.fn(),
        exit: vi.fn(),
        setLoginItemSettings: vi.fn(),
        whenReady: () => ({
            // eslint-disable-next-line unicorn/no-thenable -- Capture the startup promise discarded by the main entry.
            then: (fn: () => Promise<void>) => {
                started = fn();
            },
        }),
    });
    class WindowMock extends EventEmitter {
        static getAllWindows() {
            return windows.filter((w) => !w.destroyed);
        }
        static fromWebContents(sender: unknown) {
            return WindowMock.getAllWindows().find((w) => w.webContents === sender);
        }
        visible = false;
        destroyed = false;
        minimized = false;
        readonly webContents = Object.assign(new EventEmitter(), {
            mainFrame: { url: '' },
            setWindowOpenHandler: vi.fn(),
            getURL: (): string => this.webContents.mainFrame.url,
            isDestroyed: () => this.destroyed,
            isDevToolsOpened: vi.fn(() => false),
            send: vi.fn(),
            isLoading: () => false,
        });
        constructor(readonly options: Bounds) {
            super();
            windows.push(this);
            app.emit('web-contents-created', {}, this.webContents);
        }
        loadURL(url: string) {
            this.webContents.mainFrame.url = url;
            return Promise.resolve();
        }
        isFocused = vi.fn(() => false);
        isVisible() {
            return this.visible;
        }
        isDestroyed() {
            return this.destroyed;
        }
        isMinimized() {
            return this.minimized;
        }
        restore() {
            this.minimized = false;
        }
        getSize() {
            return [this.options.width, this.options.height];
        }
        getPosition() {
            return [this.options.x, this.options.y];
        }
        setMenu = vi.fn();
        setAlwaysOnTop = vi.fn();
        setPosition = vi.fn();
        setBounds = vi.fn();
        setSize = vi.fn();
        focus = vi.fn();
        maximize = vi.fn();
        show() {
            this.visible = true;
        }
        showInactive() {
            this.visible = true;
        }
        hide() {
            this.visible = false;
        }
        close() {
            if (this.destroyed) return;
            this.destroyed = true;
            this.visible = false;
            this.webContents.emit('destroyed');
            this.emit('closed');
        }
    }
    const tray = Object.assign(new EventEmitter(), {
        setContextMenu: vi.fn(),
        setToolTip: vi.fn(),
        setImage: vi.fn(),
        isDestroyed: (): boolean => false,
        getBounds: () => ({ x: 1320, y: 901, width: 30, height: 30 }),
    });
    const prompt = vi
        .fn<(...args: unknown[]) => Promise<{ response: number }>>()
        .mockResolvedValue({ response: 0 });
    const clipboard = {
        writeText: vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined),
    };
    const shell = { openExternal: vi.fn(async () => {}), showItemInFolder: vi.fn() };
    const powerMonitor = new EventEmitter();
    const menu = {
        setApplicationMenu: vi.fn(),
        buildFromTemplate: vi.fn((items: MenuItem[]) => ({
            items,
            popup: vi.fn<(options: { callback: () => void }) => void>(),
        })),
    };
    const electron = {
        app,
        BrowserWindow: WindowMock,
        Tray: function Tray() {
            return tray;
        },
        Menu: menu,
        powerMonitor,
        clipboard,
        shell,
        ipcMain: {
            handle: (name: string, handler: Handler) => handlers.set(name, handler),
            on: (name: string, fn: Handler) => listeners.set(name, fn),
        },
        protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
        nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: false }),
        dialog: {
            showMessageBoxSync: vi.fn(),
            showMessageBox: prompt,
            showSaveDialog: async () => ({ canceled: true }),
        },
        screen: {
            getPrimaryDisplay: () => display,
            getDisplayNearestPoint: () => display,
            getCursorScreenPoint: () => ({ x: 0, y: 0 }),
        },
        nativeImage: { createFromBitmap: () => ({ isEmpty: () => false }) },
        systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: true }) },
        session: {
            fromPartition: () => ({
                clearAuthCache: async () => {},
                closeAllConnections: async () => {},
                clearStorageData: async () => {},
                setUserAgent: vi.fn(),
                allowNTLMCredentialsForDomains: vi.fn(),
                setCertificateVerifyProc: vi.fn(),
                cookies: { get: async () => [] },
            }),
            defaultSession: {
                setPermissionRequestHandler: vi.fn(),
                setPermissionCheckHandler: vi.fn(),
            },
        },
        globalShortcut: {
            register: vi.fn<(key: string, press: () => void) => boolean>(() => true),
            isRegistered: vi.fn(() => true),
            unregister: vi.fn(),
            unregisterAll: vi.fn(),
        },
        Notification: { isSupported: () => false },
        safeStorage: {
            setUsePlainTextEncryption: vi.fn(),
            isEncryptionAvailable: () => !!services,
            encryptString: (s: string) => Buffer.from(s),
            decryptString: (b: Buffer) => b.toString(),
        },
        net: {
            isOnline: () => !!services,
            request: vi.fn(() => {
                throw new Error('Offline fixture');
            }),
        },
    };
    if (services) {
        vi.doMock('../src/main/owa/client', () => ({
            OwaClient: function OwaClient() {
                return { ...services.client };
            },
        }));
        vi.doMock('../src/main/toasts', () => services.notifications);
    }
    vi.doMock('electron', () => electron);
    vi.doMock('electron-updater', () => ({ NsisUpdater: EventEmitter }));
    cleanup.push(() => {
        try {
            app.emit('before-quit');
            app.emit('will-quit');
        } finally {
            vi.clearAllTimers();
            rmSync(directory, { recursive: true, force: true });
        }
    });
    await import('../src/main');
    await started;
    await vi.advanceTimersByTimeAsync(0);
    const win = (route: string) => {
        const w = WindowMock.getAllWindows().find((item) =>
            item.webContents.mainFrame.url.endsWith(`#/${route}`),
        );
        if (!w) throw new Error(`Missing window ${route}`);
        return w;
    };
    const call = async (route: string, key: keyof typeof IPC, ...args: unknown[]) => {
        const sender = win(route).webContents;
        const handler = handlers.get(IPC[key]) ?? listeners.get(IPC[key]);
        if (!handler) throw new Error(`Missing IPC ${key}`);
        return handler({ sender, senderFrame: sender.mainFrame }, ...args);
    };
    const snap = async (route = 'popup') => (await call(route, 'getSnapshot')) as Snapshot;
    return {
        processEvents,
        app,
        win,
        windows,
        display,
        tray,
        menu,
        prompt,
        clipboard,
        shell,
        powerMonitor,
        handlers,
        call,
        snap,
        ready: (route = 'popup') =>
            win(route).webContents.emit('console-message', {
                level: 'info',
                message: RENDERER_READY_MESSAGE,
            }),
        shortcuts: electron.globalShortcut,
        net: electron.net,
    };
}
