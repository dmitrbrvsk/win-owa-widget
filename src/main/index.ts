// Electron main process: tray, windows, IPC.
import {
    app,
    BrowserWindow,
    clipboard,
    dialog,
    ipcMain,
    Menu,
    nativeImage,
    nativeTheme,
    net,
    powerMonitor,
    shell,
    systemPreferences,
    Tray,
} from 'electron';
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { accountOwner } from '../shared/accountOwner';
import { type AccountDraft, accountDraft } from '../shared/accounts';
import { calendarDateValue, parseCalendarSelection } from '../shared/calendar';
import { describeChanges, type EventChange } from '../shared/changes';
import { supportReport } from '../shared/diagnostics';
import { displayTitle, joinCandidates, joinUrlForActions } from '../shared/events';
import { dict, type Lang } from '../shared/i18n';
import { meetingCancelText, meetingChangeText, meetingConfirmText } from '../shared/meetingConfirm';
import { type ExtraHistory, profileAllows, reminderLead } from '../shared/meetingExtras';
import { meetingMenuItems } from '../shared/meetingMenu';
import { linksInText, safeUrl, urlHost } from '../shared/meetingUrl';
import { privateEvent } from '../shared/privacy';
import { replyBody, replyConfirmText } from '../shared/replyText';
import { serverKey } from '../shared/serverUrl';
import { SnapshotPublisher, snapshotScope } from '../shared/snapshotTransport';
import { type SnapshotState } from '../shared/snapshotTypes';
import { trayPresentation } from '../shared/status';
import { oneLine } from '../shared/text';
import { doneText, noteToast, reminderToast } from '../shared/toasts';
import { tooltipFor } from '../shared/trayTooltip';
import {
    type AppSettings,
    type CalendarEvent,
    type CalendarSelection,
    type CreateMeetingInput,
    type CreateMeetingPrefill,
    type EditMeetingInput,
    IPC,
    type MeetingBefore,
    type MeetingReplyInput,
    type SettingsUpdate,
} from '../shared/types';
import {
    isFingerprint,
    parseAvailabilityRequest,
    parseClipboardText,
    parseCreatePrefill,
    parseEditMeeting,
    parseHeight,
    parseId,
    parseMeetingReply,
    parseMinutes,
    parsePeopleQuery,
    parseRsvpAction,
    parseStatsRequest,
    parseUrlArg,
} from '../shared/validate';

import { createAppMcp } from './mcp/appMcp';
import { type McpController } from './mcp/controller';
import { OwaError } from './owa/errors';
import { changedFields } from './owa/ewsMeeting';
import { MIGRATED_ACCOUNT_ID } from './accountProfiles';
import { confirmAccountRecovery } from './accountRecovery';
import { createAppUpdates } from './appUpdates';
import { CalendarAccounts } from './calendarAccounts';
import { CalendarService, STALE_MEETING_MESSAGE } from './calendarService';
import { confirmCertificateTrust } from './certificateConsent';
import { exportStats } from './exportStats';
import { HotkeyController, hotkeyJoinUrl } from './hotkeys';
import { describeError, log, logPath } from './log';
import { registerMail } from './mailIpc';
import { registerMeetingData } from './meetingDataIpc';
import { MeetingExtrasStore } from './meetingExtrasStore';
import { MeetingGate, SlidingWindow } from './meetingGate';
import { decisionKey, reminderKey, ReminderScheduler } from './reminders';
import { loadReminderState, saveReminderState } from './reminderStorage';
import { reminderAsToast, ReminderWindow } from './reminderWindow';
import { installRendererProtocol, registerRendererScheme } from './rendererProtocol';
import { afterRendererReady } from './rendererReady';
import { hardenSession, hardenWebContents, isTrustedSender } from './security';
import { isFirstRun } from './store';
import {
    closeAccountToasts,
    closeAllToasts,
    closeReminderToast,
    dismissToastGroup,
    hasReminderToast,
    showToast,
    toastsSupported,
} from './toasts';
import { TrayPulse } from './trayPulse';
import { drawTrayBitmap, TRAY_ICON_SIZE } from './trayRaster';
import { type UpdateNotifications } from './updateNotifications';
import {
    createAvailability,
    createCalendarWindow,
    createMeetingWindow,
    createMini,
    createPopup,
    createReminder,
    createSettings,
    createStats,
    createWelcome,
    fitReminder,
    popupSize,
    positionPopup,
} from './windows';

// Demo data and the screenshot hook are developer tools: an installed build ignores them.
const DEMO = !app.isPackaged && (process.env.OWA_DEMO === '1' || process.argv.includes('--demo'));

registerRendererScheme();
app.setAppUserModelId('com.dmitrbrvsk.owawidget');

// A tray widget has nothing for a GPU to do: software rendering inside the browser process drops
// a whole Chromium process (and its memory) and sidesteps driver glitches on corporate laptops.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('in-process-gpu');

const VERSION = app.getVersion();
const sleep = (ms: number) =>
    new Promise<void>((r) => {
        setTimeout(r, ms);
    });

const instanceFile = () => nodePath.join(app.getPath('userData'), 'instance.json');

/** The running instance leaves its version here, so a second launch knows whether to wait for a handover. */
function runningVersion(): string | undefined {
    try {
        return (JSON.parse(readFileSync(instanceFile(), 'utf8')) as { version?: string }).version;
    } catch {
        return undefined;
    }
}

/**
 * One instance at a time. The same build launched again just brings the running popup forward and
 * exits. A different build asks the running one to quit and waits for the lock (builds before 0.1.6
 * do not answer, so the wait ends in a dialog that says where to close them).
 */
async function acquireSingleInstance(): Promise<'ok' | 'same' | 'busy'> {
    const sameBuild = runningVersion() === VERSION;
    for (let attempt = 0; attempt < 40; attempt++) {
        if (app.requestSingleInstanceLock({ version: VERSION, attempt })) {
            try {
                mkdirSync(app.getPath('userData'), { recursive: true });
                writeFileSync(
                    instanceFile(),
                    JSON.stringify({ version: VERSION, pid: process.pid }),
                );
            } catch (e) {
                log.warn(`instance marker not written: ${describeError(e)}`);
            }
            return 'ok';
        }
        if (sameBuild) return 'same';
        // eslint-disable-next-line no-await-in-loop -- Single-instance handover polls the native lock sequentially with a bounded delay.
        await sleep(250);
    }
    return 'busy';
}

process.on('uncaughtException', (e) =>
    log.error(`uncaught: ${describeError(e)}\n${e.stack ?? ''}`),
);
process.on('unhandledRejection', (e) => log.error(`unhandled rejection: ${describeError(e)}`));

let tray: Tray | undefined;
let popup: BrowserWindow | undefined;
let calendarWin: BrowserWindow | undefined;
let pendingCalendarSelection: CalendarSelection | null = null;
let settingsWin: BrowserWindow | undefined;
let createWin: BrowserWindow | undefined;
/** What the "Create meeting" window was last asked to start with; it asks for it when it opens. */
let pendingPrefill: CreateMeetingPrefill | null = null;
let availabilityWin: BrowserWindow | undefined;
let statsWin: BrowserWindow | undefined;
let welcomeWin: BrowserWindow | undefined;
let reminderWindow: ReminderWindow;
let lastPopupHide = 0;
/** When the native "Copy…" menu of a meeting was opened (0: none). The menu takes the focus from the popup, which would hide it. */
let meetingMenuOpenedAt = 0;
/** A menu that never reports closing must not keep the popup from ever hiding again. */
const MENU_GUARD_MS = 120_000;
let service: CalendarService;
let updateNotifications: UpdateNotifications;
let mcp: McpController;
let accounts: CalendarAccounts | undefined;
let mail: ReturnType<typeof registerMail> | undefined;
const windowAccounts = new WeakMap<Electron.WebContents, { id: string }>();

function initializeCalendarRuntime() {
    accounts = DEMO ? undefined : new CalendarAccounts(() => net.isOnline());
    service = accounts?.empty ?? new CalendarService(DEMO, () => net.isOnline());
    return accounts ?? service;
}

function calendarFor(sender?: Electron.WebContents) {
    if (!accounts) return service;
    const selected = sender && windowAccounts.get(sender);
    return selected ? accounts.calendar(selected.id) : accounts.primary;
}

function calendarContext(sender: Electron.WebContents, source?: unknown) {
    const calendar = calendarFor(sender);
    const selected = windowAccounts.get(sender);
    const revision = calendar.accountRevision;
    if (accounts && source !== undefined && source !== (selected?.id ?? accounts.primaryId))
        throw new Error('Аккаунт изменился: повторите действие');
    const checkSelection = () => {
        if (windowAccounts.get(sender) !== selected || calendarFor(sender) !== calendar)
            throw new Error('Аккаунт изменился: повторите действие');
    };
    const check = () => {
        checkSelection();
        if (calendar.accountRevision !== revision)
            throw new Error('Аккаунт изменился: повторите действие');
    };
    return { calendar, check, checkSelection, id: selected?.id ?? accounts?.primaryId };
}

function eventTarget(id: unknown) {
    const local = parseId(id);
    return accounts ? accounts.target(local) : { calendar: service, id: local };
}

function calendarEvents() {
    return accounts?.events ?? service.events;
}

function calendarRevision() {
    return accounts?.revision ?? service.accountRevision;
}

function syncCalendars(reason: 'manual' | 'auto' | 'popup') {
    return accounts ? accounts.syncNow(reason) : service.syncNow(reason);
}
let reminders: ReminderScheduler;
let extras: MeetingExtrasStore;
let mini: { win: BrowserWindow; owner: string } | undefined;
let quitting = false;
const extrasOwner = (calendar = calendarFor()) => accountOwner(calendar.settings.account);
function eventOwner(event: CalendarEvent) {
    const id = event.accountId;
    return extrasOwner(id && accounts?.has(id) ? accounts.calendar(id) : calendarFor());
}

function groupEvents<K>(events: CalendarEvent[], key: (event: CalendarEvent) => K) {
    const groups = new Map<K, CalendarEvent[]>();
    for (const event of events) {
        const id = key(event);
        const group = groups.get(id);
        if (group) group.push(event);
        else groups.set(id, [event]);
    }
    return groups;
}

function decorateEvents(events: CalendarEvent[]) {
    if (!extras) return events;
    const registry = accounts;
    if (!registry) return extras.decorate(extrasOwner(), events);
    const decorated = new Map<string, CalendarEvent>();
    for (const [id, list] of groupEvents(events, (event) => event.accountId)) {
        if (!id || !registry.has(id)) continue;
        const owner = extrasOwner(registry.calendar(id));
        for (const event of extras.decorate(owner, list, (e) => registry.sourceId(e.id) ?? e.id))
            decorated.set(event.id, event);
    }
    return events.map((event) => decorated.get(event.id) ?? event);
}

const decoratedEvents = () => decorateEvents(calendarEvents());
function refreshMini() {
    const owner = extrasOwner();
    const enabled = extras.preferences(owner).mini;
    if (mini && (!enabled || mini.owner !== owner || mini.win.isDestroyed())) {
        const { win } = mini;
        mini = undefined;
        if (!win.isDestroyed()) win.close();
    }
    if (!enabled || mini) return;
    const win = createMini(service.settings.theme);
    mini = { win, owner };
    win.once('closed', () => {
        if (mini?.win !== win) return;
        mini = undefined;
        if (quitting || owner !== extrasOwner()) return;
        try {
            extras.setPreferences(owner, { mini: false });
            broadcast();
        } catch (e) {
            log.warn(`mini: could not save closed state: ${describeError(e)}`);
        }
    });
}
function recordReminders(
    events: CalendarEvent[],
    status: ExtraHistory['status'],
    displayConfirmed?: true,
) {
    const { privacyMode } = service.settings;
    for (const [owner, group] of groupEvents(events, eventOwner)) {
        extras.record(
            owner,
            group.map((e) => ({
                key: `reminder|${reminderKey(e)}`,
                title: privacyMode ? '' : e.title.slice(0, 500),
                at: new Date().toISOString(),
                kind: 'reminder',
                status,
                displayConfirmed,
            })),
        );
    }
}

const reminderStorageOwner = () => (accounts ? 'calendar-accounts-v1' : extrasOwner());

function previousReminderDecisions() {
    const registry = accounts;
    if (!registry?.has(MIGRATED_ACCOUNT_ID)) return;
    const owner = extrasOwner(registry.calendar(MIGRATED_ACCOUNT_ID));
    const legacy = loadReminderState(owner);
    return (event: CalendarEvent) => {
        if (event.accountId !== MIGRATED_ACCOUNT_ID || eventOwner(event) !== owner) return;
        const raw = registry.sourceId(event.id);
        return raw ? legacy.get(decisionKey(`${raw}|${event.start}`)) : undefined;
    };
}

function recordedReminders() {
    if (!accounts) return extras.reminderKeys(extrasOwner());
    const recorded = new Set<string>();
    for (const [owner, events] of groupEvents(calendarEvents(), eventOwner)) {
        const history = extras.reminderKeys(owner);
        for (const key of history) recorded.add(key);
        for (const event of events) {
            const raw = accounts.sourceId(event.id);
            if (raw && history.has(`${raw}|${event.start}`)) recorded.add(reminderKey(event));
        }
    }
    return recorded;
}

function reminderMinutesForEvents() {
    const { reminderMinutes } = service.settings;
    const registry = accounts;
    const owners = registry
        ? registry.summaries().map(({ id }) => extrasOwner(registry.calendar(id)))
        : [extrasOwner()];
    if (!owners.some((owner) => extras.preferences(owner).smart)) return reminderMinutes;
    return (event: CalendarEvent) => {
        const preferences = extras.preferences(eventOwner(event));
        return preferences.smart
            ? reminderLead(event, preferences, reminderMinutes)
            : reminderMinutes;
    };
}

// System-wide key combinations (see hotkeys.ts); their handlers are the functions declared below.
const hotkeys = new HotkeyController(
    {
        join: () => {
            const url = hotkeyJoinUrl(calendarEvents(), service.settings.privacyMode);
            if (url) void openExternal(url);
            else showPopup();
        },
        open: () => (popup?.isVisible() ? hidePopup() : showPopup()),
        create: () => openCreateMeeting(),
        palette: () => openPalette(),
    },
    () => broadcast(),
);

/** 16×16 calendar outline, used until the renderer draws the live icon. */
function placeholderIcon() {
    const size = 32;
    const buf = Buffer.alloc(size * size * 4);
    const px = (x: number, y: number) => {
        const i = (y * size + x) * 4;
        buf[i] = 0xff;
        buf[i + 1] = 0xff;
        buf[i + 2] = 0xff;
        buf[i + 3] = 0xff;
    };
    for (let x = 4; x < 28; x++) {
        for (let t = 0; t < 2; t++) {
            px(x, 6 + t);
            px(x, 26 + t);
            px(x, 11 + t);
        }
    }
    for (let y = 6; y < 28; y++) {
        for (let t = 0; t < 2; t++) {
            px(4 + t, y);
            px(26 + t, y);
        }
    }
    for (let y = 3; y < 8; y++) {
        px(10, y);
        px(11, y);
        px(20, y);
        px(21, y);
    }
    return nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 2 });
}

let taskbarLight = false;

/** Windows 10/11 keep the taskbar theme separately from the app theme. */
function readTaskbarTheme() {
    if (process.platform !== 'win32') return;
    // Full path: a program named reg.exe earlier in PATH must not be able to stand in.
    const reg = nodePath.join(
        process.env.SystemRoot ?? String.raw`C:\Windows`,
        'System32',
        'reg.exe',
    );
    execFile(
        reg,
        [
            'query',
            String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize`,
            '/v',
            'SystemUsesLightTheme',
        ],
        { windowsHide: true, timeout: 3000 },
        (err, stdout) => {
            const light = !err && /SystemUsesLightTheme\s+REG_DWORD\s+0x1/i.test(stdout);
            if (light !== taskbarLight) {
                taskbarLight = light;
                broadcast();
                refreshTray();
            }
        },
    );
}

/**
 * Only a link the main process itself handed to a window is ever opened in the browser: the join
 * link of a meeting and the links inside the location and the description it served. A window that
 * has been taken over therefore cannot use `owa:openUrl` as a way out for what it has read — the
 * browser would otherwise carry the calendar, the server address and the user name to any site.
 */
const openableLinks = new Set<string>();
const MAX_OPENABLE_LINKS = 5000;
let linkedEvents: CalendarEvent[] | undefined;

function allowLink(url: string | undefined | null) {
    const safe = safeUrl(url ?? undefined);
    if (!safe) return;
    if (openableLinks.size >= MAX_OPENABLE_LINKS) openableLinks.clear();
    openableLinks.add(safe);
}

/** The links of the meetings as the windows see them now; recomputed only when the list changes. */
function refreshOpenableLinks() {
    if (calendarEvents() === linkedEvents) return;
    linkedEvents = calendarEvents();
    for (const e of linkedEvents) {
        allowLink(e.joinUrl);
        if (e.location) for (const u of linksInText(e.location)) allowLink(u);
    }
}

function visibleEvents(events: CalendarEvent[]): CalendarEvent[] {
    if (service.settings.privacyMode) return events.map((e) => privateEvent(e, uiLang()));
    return decorateEvents(events);
}
function snapshotState(): SnapshotState {
    refreshOpenableLinks();
    const calendar = calendarFor();
    const { sync, accountId } = accounts?.syncState ?? { sync: service.sync };
    return {
        accounts: accounts?.summaries(service.settings.privacyMode),
        primaryAccountId: accounts?.primaryId,
        selectedAccountId: accounts?.primaryId,
        syncAccountId: accountId,
        sync: service.settings.privacyMode
            ? {
                  phase: sync.phase,
                  lastSuccess: sync.lastSuccess,
                  errorKind: sync.errorKind,
                  cacheWriteFailed: sync.cacheWriteFailed,
              }
            : sync,
        settings: service.settings.privacyMode ? service.settings : calendar.settings,
        demo: DEMO,
        version: app.getVersion(),
        taskbarLight,
        logPath: logPath(),
        noteIds: service.settings.privacyMode ? [] : (accounts?.noteIds() ?? service.noteIds()),
        hasUnassignedNotes: service.hasUnassignedNotes(),
        accountRecovery: calendar.accountRecovery,
        participantGroups: service.settings.privacyMode
            ? { account: 'private', groups: [] }
            : calendar.participantGroupState(),
        hotkeyProblems: hotkeys.problems,
        extraPreferences: extras?.preferences(extrasOwner()),
        extrasStorage: service.settings.privacyMode
            ? undefined
            : extras?.storageStatus(extrasOwner()),
        updateNotice: updateNotifications?.state(),
    };
}

function snapshotFor<T extends SnapshotState>(message: T, sender?: Electron.WebContents): T {
    const selected = sender && windowAccounts.get(sender);
    if (!accounts || !selected || !accounts.has(selected.id)) return message;
    if (message.settings.privacyMode) return { ...message, selectedAccountId: selected.id };
    const calendar = accounts.calendar(selected.id);
    return {
        ...message,
        selectedAccountId: selected.id,
        syncAccountId: selected.id,
        settings: calendar.settings,
        sync: calendar.sync,
        accountRecovery: calendar.accountRecovery,
        participantGroups: calendar.participantGroupState(),
        extraPreferences: extras?.preferences(extrasOwner(calendar)),
        extrasStorage: extras?.storageStatus(extrasOwner(calendar)),
    };
}

const snapshotPublisher = new SnapshotPublisher();
function snapshotSource() {
    return {
        state: snapshotState(),
        events: calendarEvents(),
        scope: `${snapshotScope(calendarRevision(), service.settings, uiLang())}:${
            extras?.revision ?? 0
        }`,
        project: () => visibleEvents(calendarEvents()),
    };
}
function snapshot(sender?: Electron.WebContents) {
    return snapshotFor(snapshotPublisher.capture(snapshotSource(), true), sender);
}
function broadcast() {
    if (!service.settings.mailEnabled || service.settings.privacyMode) mail?.invalidate();
    const s = snapshotPublisher.capture(snapshotSource());
    for (const w of BrowserWindow.getAllWindows())
        if (!w.isDestroyed()) w.webContents.send(IPC.snapshot, snapshotFor(s, w.webContents));
    updateTrayMenu();
}

function ensurePopup(): BrowserWindow {
    if (popup && !popup.isDestroyed()) return popup;
    popup = createPopup(service.settings.popupSize, service.settings.theme);
    popup.on('blur', () => {
        if (popup?.webContents.isDevToolsOpened()) return;
        if (meetingMenuOpenedAt && Date.now() - meetingMenuOpenedAt < MENU_GUARD_MS) return; // the menu has the focus, not another program
        hidePopup();
    });
    popup.on('closed', () => {
        popup = undefined;
    });
    return popup;
}

/**
 * The popup is a whole browser process, about 60 MB. It is kept for a few minutes after it hides, so
 * opening it again in a burst of looks at the calendar is instant, and then released: the tray icon is
 * drawn by the main process and no longer needs it.
 */
// (A copy run from source may shorten the wait, to test the release; an installed build ignores it.)
const POPUP_IDLE_MS =
    !app.isPackaged && Number(process.env.OWA_POPUP_IDLE_MS) > 0
        ? Number(process.env.OWA_POPUP_IDLE_MS)
        : 3 * 60_000;
let popupIdleTimer: NodeJS.Timeout | undefined;

function cancelPopupRelease() {
    if (popupIdleTimer) clearTimeout(popupIdleTimer);
    popupIdleTimer = undefined;
}

function schedulePopupRelease() {
    cancelPopupRelease();
    popupIdleTimer = setTimeout(() => {
        popupIdleTimer = undefined;
        if (
            !popup ||
            popup.isDestroyed() ||
            popup.isVisible() ||
            popup.webContents.isDevToolsOpened()
        )
            return;
        popup.close();
    }, POPUP_IDLE_MS);
}

function openPalette() {
    showPopup();
    if (!popup || service.settings.privacyMode) return;
    const win = popup;
    const revision = calendarRevision();
    afterRendererReady(win.webContents, () => {
        if (!win.isDestroyed() && calendarRevision() === revision && !service.settings.privacyMode)
            win.webContents.send(IPC.paletteRequested);
    });
}

function hidePopup() {
    if (popup?.isVisible()) {
        popup.hide();
        lastPopupHide = Date.now();
        schedulePopupRelease();
    }
}

function showPopup() {
    const fresh = !popup || popup.isDestroyed();
    const win = ensurePopup();
    cancelPopupRelease();
    const reveal = () => {
        if (win.isDestroyed()) return;
        positionPopup(win, tray?.getBounds());
        win.show();
        win.focus();
        win.webContents.send(IPC.popupShown);
    };
    // A window that was released is built again: it appears once it has painted, not as an empty frame.
    if (fresh) win.once('ready-to-show', reveal);
    else reveal();
    void syncCalendars('popup');
}

/**
 * Right-click on a meeting: a native menu with three ways to copy it. The page sends only the id;
 * the title, time and link come from the meeting the service holds, and the clipboard is written
 * here, so a page cannot put its own text on the clipboard through this menu.
 */
/** Right-clicking is a human action: a page that asks faster than this is not a person with a mouse. */
const menuOpenings = new SlidingWindow(20, 60_000);
/** Saving a note is a human action too: autosave writes once a pause in typing, not many times a second. */
const noteWrites = new SlidingWindow(60, 60_000);

function openMeetingMenu(win: BrowserWindow, eventId: string) {
    if (meetingMenuOpenedAt && Date.now() - meetingMenuOpenedAt < MENU_GUARD_MS) return; // one menu at a time
    if (!menuOpenings.allows(Date.now())) return;
    menuOpenings.take(Date.now());
    const meeting = calendarEvents().find((e) => e.id === eventId);
    if (!meeting) return; // gone with the last sync
    const menu = Menu.buildFromTemplate(
        meetingMenuItems(meeting, uiLang()).map((item) => ({
            label: item.label,
            // The clipboard can be locked by another program for a moment; that is logged, without the text.
            click: () => {
                void clipboard
                    .writeText(item.text)
                    .catch((e) =>
                        log.warn(`copy from the meeting menu failed: ${describeError(e)}`),
                    );
            },
        })),
    );
    meetingMenuOpenedAt = Date.now();
    menu.popup({
        window: win,
        callback: () => {
            // The guard stays up a moment longer: Windows hands the focus back (and may deliver a late blur)
            // just after the menu closes. If the menu was dismissed by a click on another program the popup
            // is not focused by then, and it hides as it would have on blur.
            setTimeout(() => {
                meetingMenuOpenedAt = 0;
                if (
                    popup &&
                    !popup.isDestroyed() &&
                    popup.isVisible() &&
                    !popup.isFocused() &&
                    !popup.webContents.isDevToolsOpened()
                )
                    hidePopup();
            }, 200);
        },
    });
}

function togglePopup() {
    // A click on the tray first blurs (and hides) the popup; don't reopen it right away.
    if (Date.now() - lastPopupHide < 250) return;
    if (popup?.isVisible()) hidePopup();
    else showPopup();
}

function openCalendar(selection?: CalendarSelection) {
    hidePopup();
    if (calendarWin && !calendarWin.isDestroyed()) {
        if (selection) {
            pendingCalendarSelection = selection;
            calendarWin.webContents.send(IPC.calendarSelection, selection);
        }
        if (calendarWin.isMinimized()) calendarWin.restore();
        calendarWin.show();
        calendarWin.focus();
        return;
    }
    pendingCalendarSelection = selection ?? null;
    calendarWin = createCalendarWindow(service.settings.theme);
    calendarWin.on('closed', () => {
        calendarWin = undefined;
        pendingCalendarSelection = null;
    });
}
// ---------- Settings ----------

function openSettings() {
    hidePopup();
    if (settingsWin && !settingsWin.isDestroyed()) {
        settingsWin.show();
        settingsWin.focus();
        return;
    }
    settingsWin = createSettings(service.settings.theme);
    if (accounts?.primaryId)
        windowAccounts.set(settingsWin.webContents, { id: accounts.primaryId });
    settingsWin.on('closed', () => {
        settingsWin = undefined;
        hotkeys.pause(false); // a recording left half-way must not leave the combinations off
    });
    settingsWin.webContents.on('render-process-gone', () => hotkeys.pause(false));
}

/** First run: the settings, and when they are closed the widget shows itself once. */
function openSettingsForSetup() {
    openSettings();
    settingsWin?.once('closed', () => {
        if (!popup?.isVisible()) showPopup();
    });
}
// ---------- Create meeting ----------

/**
 * Opens the "Create meeting" window, or focuses it. With a prefill (already validated by the
 * caller) an open window starts over with it; without one an open window is left as the person has it.
 */
function openCreateMeeting(prefill?: CreateMeetingPrefill, accountId = accounts?.primaryId) {
    hidePopup();
    if (
        createWin &&
        !createWin.isDestroyed() &&
        prefill !== undefined &&
        accounts &&
        windowAccounts.get(createWin.webContents)?.id !== accountId
    ) {
        createWin.close();
    }
    if (createWin && !createWin.isDestroyed()) {
        if (prefill !== undefined) {
            pendingPrefill = prefill;
            if (accountId) windowAccounts.set(createWin.webContents, { id: accountId });
            createWin.webContents.send(IPC.snapshot, snapshot(createWin.webContents));
            createWin.webContents.send(IPC.createPrefill, prefill);
        }
        if (createWin.isMinimized()) createWin.restore();
        createWin.show();
        createWin.focus();
        return;
    }
    pendingPrefill = prefill ?? null;
    createWin = createMeetingWindow(service.settings.theme);
    if (accountId) windowAccounts.set(createWin.webContents, { id: accountId });
    createWin.on('closed', () => {
        createWin = undefined;
        pendingPrefill = null;
    });
}

// ---------- Free time search ----------

function openAvailability() {
    hidePopup();
    if (availabilityWin && !availabilityWin.isDestroyed()) {
        availabilityWin.show();
        availabilityWin.focus();
        return;
    }
    availabilityWin = createAvailability(service.settings.theme);
    if (accounts?.primaryId)
        windowAccounts.set(availabilityWin.webContents, { id: accounts.primaryId });
    availabilityWin.on('closed', () => {
        availabilityWin = undefined;
    });
}

// ---------- Meeting statistics ----------

function openStats() {
    hidePopup();
    if (statsWin && !statsWin.isDestroyed()) {
        statsWin.show();
        statsWin.focus();
        return;
    }
    statsWin = createStats(service.settings.theme);
    if (accounts?.primaryId) windowAccounts.set(statsWin.webContents, { id: accounts.primaryId });
    statsWin.on('closed', () => {
        statsWin = undefined;
    });
}

// ---------- The tour on the first run ----------

function openWelcome() {
    hidePopup();
    if (welcomeWin && !welcomeWin.isDestroyed()) {
        welcomeWin.show();
        welcomeWin.focus();
        return;
    }
    welcomeWin = createWelcome(service.settings.theme);
    welcomeWin.on('closed', () => {
        welcomeWin = undefined;
        // However it was closed — the last step, "Пропустить" or the window's own cross — it has been
        // seen, and it is not shown again by itself. Without a server there is still nothing to show,
        // so the settings open even for someone who skipped the tour.
        const first = !service.settings.welcomeDone;
        service.markWelcomeDone();
        if (first && !DEMO) openSettingsForSetup();
    });
}

// ---------- Reminder ----------

function showReminder(due: CalendarEvent[], acknowledge: (events: CalendarEvent[]) => void) {
    const events = due.filter((e) => profileAllows(e, extras.preferences(eventOwner(e))));
    const suppressed = due.filter((e) => !events.includes(e));
    if (suppressed.length) {
        recordReminders(suppressed, 'suppressed');
        acknowledge(suppressed);
    }
    if (!events.length) return;
    const revision = calendarRevision();
    presentReminder(events, (shown) => {
        const current =
            revision === calendarRevision()
                ? shown
                : shown.filter((event) => calendarEvents().some(({ id }) => id === event.id));
        if (!current.length) return;
        recordReminders(current, 'shown', true);
        acknowledge(current);
    });
}

let activeReminderToast:
    { events: CalendarEvent[]; displayed: (shown: CalendarEvent[]) => void } | undefined;

function presentReminder(events: CalendarEvent[], displayed: (shown: CalendarEvent[]) => void) {
    const fallback = () => reminderWindow.show(events, displayed);
    if (reminderAsToast(service.settings.reminderStyle)) {
        // The link the button is labelled with, kept as it was when the toast was written. A sticky
        // notification can wait a long time, and the organizer can change the meeting meanwhile: the
        // button must never open a link the person was not shown. If it changed, the window opens instead.
        const advertised = joinUrlForActions(events[0]);
        activeReminderToast = { events, displayed };
        const shown = showToast(
            reminderToast(visibleEvents(events), new Date(), uiLang()),
            {
                onAction: (id, minutes) => {
                    if (activeReminderToast?.events !== events) return;
                    activeReminderToast = undefined;
                    switch (id) {
                        case 'join': {
                            const current = calendarEvents().find((e) => e.id === events[0].id);
                            const url = current && joinUrlForActions(current);
                            if (url && advertised && url === advertised) void openExternal(url);
                            else openMeeting(events[0].id);

                            break;
                        }
                        case 'snooze': {
                            reminders.snooze(events, minutes);
                            break;
                        }
                        case 'open':
                            showPopup();
                            break;
                        // No default
                    }
                },
                onClick: () => {
                    if (activeReminderToast?.events !== events) return;
                    activeReminderToast = undefined;
                    openMeeting(events.length === 1 ? events[0].id : undefined);
                },
                onFailed: () => {
                    if (activeReminderToast?.events !== events) return;
                    activeReminderToast = undefined;
                    fallback();
                },
                onShown: () => {
                    if (activeReminderToast?.events === events) displayed(events);
                },
            },
            { sticky: true, group: 'reminder' },
        );
        if (shown) return;
        activeReminderToast = undefined;
    }
    fallback();
}

function dropAccountNotifications(id: string) {
    closeAccountToasts(id);
    const keep = (event: CalendarEvent) => event.accountId !== id;
    reminderWindow.filter(keep);
    const active = activeReminderToast;
    if (!active || active.events.every(keep)) return;
    activeReminderToast = undefined;
    if (!hasReminderToast()) return;
    closeReminderToast();
    const remaining = active.events.filter(keep);
    if (remaining.length) presentReminder(remaining, active.displayed);
}

/** Brings the widget forward, on one meeting when it is known. */
function openMeeting(eventId?: string) {
    showPopup();
    if (!eventId || !popup) return;
    const win = popup;
    const revision = calendarRevision();
    afterRendererReady(win.webContents, () => {
        if (win.isDestroyed() || calendarRevision() !== revision || service.settings.privacyMode)
            return;
        win.webContents.send(IPC.openEvent, eventId);
    });
}

// ---------- Join ----------

async function openExternal(url: string) {
    const safe = safeUrl(url);
    if (safe) await shell.openExternal(safe);
}

function applyLoginItem() {
    if (!app.isPackaged) return;
    app.setLoginItemSettings({ openAtLogin: service.settings.launchAtLogin, args: ['--hidden'] });
}

// ---------- Change notifications ----------

const toldChanges = new Set<string>();
let noteTimes: number[] = [];
/** Whatever a server sends, the person gets at most this many notifications an hour. */
const NOTES_PER_HOUR = 6;

function uiLang(): 'ru' | 'en' {
    const pref = service.settings.language;
    if (pref === 'ru' || pref === 'en') return pref;
    return app.getLocale().toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

/** Accept pressed on an invitation's notification: answers the server, then says how it went. */
async function acceptFromToast(eventId: string) {
    const text = doneText(uiLang());
    try {
        const { calendar, id } = eventTarget(eventId);
        await calendar.respond(id, 'accept');
        showToast({ title: text.accepted, body: '', buttons: [] }, {}, { silent: true });
    } catch (e) {
        log.warn(`accept from notification failed: ${describeError(e)}`);
        showToast(
            {
                title: text.failed,
                body: service.settings.privacyMode ? '' : oneLine(describeError(e), 160),
                buttons: [],
            },
            { onClick: () => openMeeting(eventId) },
        );
    }
}

function notifyChanges(detected: EventChange[]) {
    if (!detected.length) return;
    const owner = eventOwner(detected[0].event);
    const preferences = extras.preferences(owner);
    const visible = decorateEvents(detected.map((c) => c.event));
    const allowed = (i: number) =>
        service.settings.notifyChanges &&
        toastsSupported() &&
        profileAllows(visible[i], preferences);
    extras.record(
        owner,
        detected.map((c, i) => ({
            key: [
                c.kind,
                accounts?.sourceId(c.event.id) ?? c.event.id,
                c.event.start,
                c.event.end,
            ].join('|'),
            title: service.settings.privacyMode ? '' : c.event.title.slice(0, 500),
            at: new Date().toISOString(),
            kind: c.kind,
            status: allowed(i) ? 'detected' : 'suppressed',
        })),
    );
    const changes = detected.filter((_c, i) => allowed(i));
    if (!changes.length) return;
    if (toldChanges.size > 1000) toldChanges.clear();
    // A change is told once per run, even if the server flips a meeting back and forth.
    const fresh = changes.filter((c) => {
        const key = `${c.kind}|${c.event.id}|${c.event.start}|${c.event.end}`;
        if (toldChanges.has(key)) return false;
        toldChanges.add(key);
        return true;
    });
    if (fresh.length)
        log.info(
            `changes: ${fresh.length} new (${fresh.filter((c) => c.kind === 'moved').length} moved, ${fresh.filter((c) => c.kind === 'cancelled').length} cancelled, ${fresh.filter((c) => c.kind === 'invited').length} invited)`,
        );
    const now = Date.now();
    noteTimes = noteTimes.filter((t) => now - t < 3_600_000);
    for (const note of describeChanges(
        fresh.map((c) => ({
            ...c,
            event: visibleEvents([c.event])[0],
            was: c.was ? visibleEvents([c.was])[0] : undefined,
        })),
        new Date(),
        uiLang(),
    )) {
        if (noteTimes.length >= NOTES_PER_HOUR) break;
        noteTimes.push(now);
        const { eventId } = note;
        showToast(
            noteToast(note, uiLang()),
            {
                onClick: () => openMeeting(eventId),
                onAction: (id) => {
                    if (id === 'accept' && eventId) void acceptFromToast(eventId);
                },
            },
            { accountId: fresh.find((change) => change.event.id === eventId)?.event.accountId },
        );
    }
}

// ---------- Tray ----------

function updateTrayMenu() {
    if (!tray) return;
    const join = service.settings.privacyMode ? [] : joinCandidates(calendarEvents(), new Date());
    tray.setContextMenu(
        Menu.buildFromTemplate([
            { label: 'Открыть', click: showPopup, ...hotkeys.hint('open') },
            { label: dict(uiLang()).hotkeyPalette, click: openPalette, ...hotkeys.hint('palette') },
            { label: `${dict(uiLang()).calendarTitle}…`, click: () => openCalendar() },
            ...(service.settings.mailEnabled && !service.settings.privacyMode
                ? [{ label: uiLang() === 'en' ? 'Mail…' : 'Почта…', click: () => mail?.open() }]
                : []),
            // A link to an unfamiliar site shows where it goes, as the buttons in the windows do.
            // The title is a stranger's text: one line, so it cannot run into the item's shortcut column or below it.
            ...join.map((e) => ({
                label: `Подключиться${e.platform === 'generic' ? ` (${urlHost(joinUrlForActions(e)) ?? '?'})` : ''}: ${oneLine(displayTitle(e), 40)}`,
                click: () => {
                    void openExternal(joinUrlForActions(e)!);
                },
                ...(join.length === 1 ? hotkeys.hint('join') : {}),
            })),
            {
                label: 'Создать встречу…',
                click: () => openCreateMeeting(),
                ...hotkeys.hint('create'),
            },
            {
                label: 'Обновить',
                click: () => {
                    void syncCalendars('manual');
                },
            },
            { label: 'Найти свободное время…', click: openAvailability },
            { label: 'Статистика встреч…', click: openStats },
            { type: 'separator' as const },
            {
                label: 'Режим приватности',
                type: 'checkbox' as const,
                checked: service.settings.privacyMode,
                click: () => service.setPrivacyMode(!service.settings.privacyMode),
            },
            { label: 'Настройки…', click: openSettings },
            { label: 'Выход', role: 'quit' as const },
        ]),
    );
}

let lastTooltip = '';
let lastTrayKey = '';
let baseFrame: Electron.NativeImage | undefined;
let pulseFrame: Electron.NativeImage | undefined;

/** Windows' "show animations" switched off (or a remote session): the tray icon stays still. */
function animationsAllowed(): boolean {
    try {
        const a = systemPreferences.getAnimationSettings();
        return !a.prefersReducedMotion && a.shouldRenderRichAnimation;
    } catch {
        return true;
    }
}

// Swaps the two frames while a meeting is about to start; no timer exists the rest of the time.
const trayPulse = new TrayPulse({
    show: (frame) => {
        const img = frame === 1 ? pulseFrame : baseFrame;
        if (img && tray && !tray.isDestroyed()) tray.setImage(img);
    },
    allowed: animationsAllowed,
});

/** The language the widget is shown in: the setting, or the system's when it is left on "auto" (as the windows decide it). */
function trayLang(): Lang {
    const pref = service.settings.language;
    if (pref === 'ru' || pref === 'en') return pref;
    return app.getLocale().toLowerCase().startsWith('en') ? 'en' : 'ru';
}

const bitmapImage = (bgra: Buffer) =>
    nativeImage.createFromBitmap(bgra, { width: TRAY_ICON_SIZE, height: TRAY_ICON_SIZE });

/**
 * Draws the tray icon and writes the tooltip for the clock as it is now. It runs when the calendar, the
 * taskbar theme or the language change, and on a timer; an unchanged picture neither redraws the icon
 * nor restarts the pulse.
 */
function refreshTray(now = new Date()) {
    if (!tray || tray.isDestroyed() || !service) return;
    const lang = trayLang();
    const p = trayPresentation(visibleEvents(calendarEvents()), now);
    const tooltip = tooltipFor(p, dict(lang), lang).slice(0, 127);
    lastTooltip = tooltip;
    const key = [p.kind, p.badge ?? '', p.invites, p.pulseUntil ?? '', taskbarLight, tooltip].join(
        '\n',
    );
    if (key === lastTrayKey) return;
    lastTrayKey = key;
    trayPulse.stop();
    const img = bitmapImage(drawTrayBitmap(p, taskbarLight, 'base'));
    baseFrame = img.isEmpty() ? undefined : img;
    pulseFrame = undefined;
    if (baseFrame) tray.setImage(baseFrame);
    tray.setToolTip(tooltip);
    if (baseFrame && p.pulseUntil !== undefined) {
        const alt = bitmapImage(drawTrayBitmap(p, taskbarLight, 'pulse'));
        if (!alt.isEmpty()) {
            pulseFrame = alt;
            trayPulse.start(p.pulseUntil);
        }
    }
}

// ---------- IPC ----------

/** `ipcMain.handle` that answers only our own renderer page. */
function handle<A extends unknown[]>(
    channel: string,
    fn: (e: Electron.IpcMainInvokeEvent, ...args: A) => unknown,
) {
    ipcMain.handle(channel, (e, ...args) => {
        if (!isTrustedSender(e)) throw new Error('Недопустимый отправитель');
        return fn(e, ...(args as A));
    });
}

function listen(channel: string, fn: (e: Electron.IpcMainEvent, ...args: unknown[]) => void) {
    ipcMain.on(channel, (e, ...args) => {
        if (isTrustedSender(e)) fn(e, ...args);
    });
}

/** One native confirmation at a time: a page that keeps asking cannot stack dialogs on the person. */
let modalOpen = false;

async function askNative(
    options: Electron.MessageBoxOptions,
    parent?: BrowserWindow,
): Promise<number> {
    if (modalOpen) throw new Error('Уже открыто окно подтверждения — ответьте на него');
    modalOpen = true;
    const revision = calendarRevision();
    try {
        const { response } =
            parent && !parent.isDestroyed()
                ? await dialog.showMessageBox(parent, options)
                : await dialog.showMessageBox(options);
        if (revision !== calendarRevision())
            throw new Error('Аккаунт изменился: повторите действие');
        return response;
    } finally {
        modalOpen = false;
    }
}

/**
 * Pointing the app at another server sends it the password and the Windows identity, so a change of
 * server is confirmed in a native dialog the page cannot click. Returns false when the person declines.
 */
async function confirmServerChange(host: string, parent?: BrowserWindow): Promise<boolean> {
    const answer = await askNative(
        {
            type: 'warning',
            title: 'OWA Widget',
            message: `Подключиться к серверу ${host}?`,
            detail:
                'Приложение будет отправлять на этот сервер ваш логин и пароль (а если логин не указан — данные вашей учётной записи Windows) и читать с него календарь.\n\n' +
                'Пароль, сохранённый для прежнего сервера, на новый не передаётся: его придётся ввести заново.\n\n' +
                'Если вы не меняли адрес сервера сами, нажмите «Отмена».',
            buttons: ['Отмена', 'Подключиться'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        },
        parent,
    );
    return answer === 1;
}

/** Recovery can spend another domain login attempt; only a native answer authorizes it. */
async function confirmAuthenticationRetry(parent?: BrowserWindow): Promise<boolean> {
    const ru = uiLang() !== 'en';
    return (
        (await askNative(
            {
                type: 'warning',
                title: 'OWA Widget',
                message: ru ? 'Повторить вход в Exchange?' : 'Retry signing in to Exchange?',
                detail: ru
                    ? 'Предыдущий вход завершился ошибкой. Проверьте логин и пароль: повторные ошибки могут заблокировать учетную запись компании. Если вы не запрашивали повторный вход, нажмите «Отмена».'
                    : 'The previous sign-in failed. Check your credentials: repeated failures can lock your company account. If you did not request another sign-in, press Cancel.',
                buttons: ru ? ['Отмена', 'Повторить вход'] : ['Cancel', 'Retry sign-in'],
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            },
            parent,
        )) === 1
    );
}

/**
 * "Send the invitations?" in a native dialog built from the validated meeting. The window cannot
 * click it. The default (and Esc) is "Cancel". Returns true only when the person pressed "Send".
 */
async function confirmInvitations(
    meeting: CreateMeetingInput,
    accountId?: string,
): Promise<boolean> {
    // Development only (never in an installed build): the end-to-end test runs under a bare X server
    // where nobody can click a native dialog, so it asks for the "Send" answer by environment variable.
    if (!app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1') {
        log.warn(
            'createMeeting: confirmation answered automatically (OWA_E2E_AUTOCONFIRM, development build)',
        );
        return true;
    }
    const text = meetingConfirmText(meeting, uiLang());
    const account = accounts?.summaries().find((entry) => entry.id === accountId);
    const source = uiLang() === 'en' ? 'Exchange account' : 'Аккаунт Exchange';
    const parent = createWin && !createWin.isDestroyed() ? createWin : undefined;
    const answer = await askNative(
        {
            type: 'question',
            title: 'OWA Widget',
            message: text.message,
            detail: account ? [source, account.label, '', text.detail].join('\n') : text.detail,
            buttons: text.buttons,
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        },
        parent,
    );
    return answer === 1;
}

/** "Save the change?" — built in the main process from the meeting as it is and as it would become. */
async function confirmChange(
    before: MeetingBefore,
    after: EditMeetingInput,
    fields: readonly string[],
): Promise<boolean> {
    if (!app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1') {
        log.warn(
            'editMeeting: confirmation answered automatically (OWA_E2E_AUTOCONFIRM, development build)',
        );
        return true;
    }
    const text = meetingChangeText(before, after, fields, uiLang());
    const parent = createWin && !createWin.isDestroyed() ? createWin : undefined;
    return (
        (await askNative(
            {
                type: 'question',
                title: 'OWA Widget',
                message: text.message,
                detail: before.occurrence
                    ? (uiLang() === 'ru'
                          ? 'Изменится только этот повтор.\n\n'
                          : 'Only this occurrence will change.\n\n') + text.detail
                    : text.detail,
                buttons: text.buttons,
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            },
            parent,
        )) === 1
    );
}

/** "Call the meeting off?" — the one answer that mails everybody at once, so it is asked plainly. */
/** The answer with words goes to the organizer's mailbox: the person reads the exact text first, in a dialog the page cannot click. */
async function confirmReply(event: CalendarEvent, reply: MeetingReplyInput): Promise<boolean> {
    if (!app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1') {
        log.warn(
            'replyToMeeting: confirmation answered automatically (OWA_E2E_AUTOCONFIRM, development build)',
        );
        return true;
    }
    const text = replyConfirmText(event, reply, uiLang());
    return (
        (await askNative({
            type: 'question',
            title: 'OWA Widget',
            message: text.message,
            detail: text.detail,
            buttons: text.buttons,
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        })) === 1
    );
}

async function confirmCancellation(before: MeetingBefore, count: number): Promise<boolean> {
    if (!app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1') {
        log.warn(
            'cancelMeeting: confirmation answered automatically (OWA_E2E_AUTOCONFIRM, development build)',
        );
        return true;
    }
    const text = meetingCancelText(before, count, uiLang());
    return (
        (await askNative({
            type: 'warning',
            title: 'OWA Widget',
            message: text.message,
            detail: text.detail,
            buttons: text.buttons,
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        })) === 1
    );
}

function registerIpc() {
    mail = registerMail({
        settings: () => service.settings,
        context: (sender) => calendarContext(sender),
        bind: (sender) => {
            if (accounts?.primaryId) windowAccounts.set(sender, { id: accounts.primaryId });
        },
        label: (id) =>
            id && accounts ? accounts.profile(id).label : service.settings.account.serverUrl,
        confirm: askNative,
        handle,
    });
    const updates = createAppUpdates({
        demo: service.demo,
        currentVersion: app.getVersion(),
        language: uiLang,
        changed: broadcast,
        openFailed: showPopup,
    });
    updateNotifications = updates.notifications;
    const accountSettings = (e: Electron.IpcMainInvokeEvent) => {
        if (!accounts || !settingsWin || BrowserWindow.fromWebContents(e.sender) !== settingsWin)
            throw new Error('Откройте настройки аккаунтов');
        return accounts;
    };
    handle(IPC.addAccount, async (e, raw: AccountDraft) => {
        const registry = accountSettings(e);
        const draft = accountDraft(raw);
        if (
            !(await confirmServerChange(
                serverKey(draft.settings.serverUrl),
                settingsWin ?? undefined,
            ))
        )
            throw new Error('Подключение отменено');
        accountSettings(e);
        const id = registry.add(raw);
        refreshMini();
        windowAccounts.set(e.sender, { id });
        e.sender.send(IPC.snapshot, snapshot(e.sender));
        return id;
    });
    handle(IPC.renameAccount, (e, id, label, color) => accountSettings(e).rename(id, label, color));
    handle(IPC.setPrimaryAccount, (e, id) => {
        accountSettings(e).setPrimary(id);
        refreshMini();
    });
    handle(IPC.removeAccount, async (e, id) => {
        const registry = accountSettings(e);
        const profile = registry.profile(id);
        const en = uiLang() === 'en';
        const label = profile.label || profile.settings.username || profile.settings.serverUrl;
        const answer = await askNative(
            {
                type: 'warning',
                title: 'OWA Widget',
                message: en
                    ? 'Remove this account from OWA Widget?'
                    : 'Удалить этот аккаунт из OWA Widget?',
                detail:
                    label +
                    (en
                        ? '\nIts local data and MCP access will be removed.'
                        : '\nЛокальные данные и доступ MCP будут удалены.'),
                buttons: en ? ['Cancel', 'Remove'] : ['Отмена', 'Удалить'],
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            },
            settingsWin ?? undefined,
        );
        if (answer !== 1) return;
        accountSettings(e);
        windowAccounts.delete(e.sender);
        registry.remove(profile.id);
    });
    handle(IPC.setAccountVisible, (_e, id, visible) => accounts?.setVisible(id, visible));
    handle(IPC.showAllAccounts, () => accounts?.showAll());
    handle(IPC.selectAccount, (e, id) => {
        if (!accounts) return;
        const win = BrowserWindow.fromWebContents(e.sender);
        if (
            !win ||
            ![settingsWin, createWin, availabilityWin, statsWin, mail?.window].includes(win) ||
            (win === createWin && pendingPrefill?.editId)
        )
            throw new Error('Выбор аккаунта недоступен');
        const profile = accounts.profile(id);
        windowAccounts.set(e.sender, { id: profile.id });
        e.sender.send(IPC.snapshot, snapshot(e.sender));
    });
    const groupWrites = new SlidingWindow(30, 60_000);
    const groupWrite = () => {
        if (!groupWrites.allows(Date.now())) throw new Error('Слишком часто: подождите секунду');
        groupWrites.take(Date.now());
    };
    extras = new MeetingExtrasStore(service.demo);
    reminderWindow = new ReminderWindow(
        () => createReminder(service.settings.theme),
        visibleEvents,
    );
    registerMeetingData({
        service,
        calendarFor,
        eventTarget: accounts ? eventTarget : undefined,
        extras,
        handle,
        groupWrite,
        broadcast,
        refreshMini,
        dismissReminders: (sender) => {
            const id = windowAccounts.get(sender)?.id ?? accounts?.primaryId;
            if (id) dropAccountNotifications(id);
            else {
                activeReminderToast = undefined;
                dismissToastGroup('reminder');
                reminderWindow.close();
            }
        },
    });
    handle(IPC.recoverAccountData, (e, owner) => {
        const { calendar, check } = calendarContext(e.sender);
        return confirmAccountRecovery(
            calendar,
            owner,
            async (options) => {
                const reply = await askNative(options);
                check();
                return reply;
            },
            uiLang(),
        );
    });
    handle(IPC.getMcpState, (e) =>
        mcp.state(windowAccounts.get(e.sender)?.id ?? accounts?.primaryId),
    );
    handle(IPC.setMcpAccess, (e, access: unknown) => {
        if (accounts) accountSettings(e);
        const selected = windowAccounts.get(e.sender)?.id ?? accounts?.primaryId;
        return mcp.setAccess(access, selected, calendarContext(e.sender).check);
    });
    handle(IPC.setPrivacyMode, (_e, enabled) => service.setPrivacyMode(enabled));
    handle(IPC.saveParticipantGroup, (e, account, input) => {
        groupWrite();
        return calendarFor(e.sender).saveParticipantGroup(account, input);
    });
    handle(IPC.deleteParticipantGroup, (e, account, id) => {
        groupWrite();
        calendarFor(e.sender).deleteParticipantGroup(account, id);
    });
    handle(IPC.getSupportReport, (e) =>
        supportReport(
            app.getVersion(),
            process.platform,
            process.arch,
            DEMO,
            calendarFor(e.sender).sync,
            calendarFor(e.sender).lastDiagnostics,
        ),
    );
    handle(IPC.checkForUpdates, () => updateNotifications.check());
    handle(IPC.openUpdatePage, (_e, version) => updates.open(version));
    const updatePrompts = new SlidingWindow(3, 60_000);
    handle(IPC.setUpdateNotifications, async (e, enabled) => {
        if (!settingsWin || BrowserWindow.fromWebContents(e.sender) !== settingsWin)
            throw new Error('Настройка доступна в окне настроек');
        if (typeof enabled !== 'boolean') throw new Error('Invalid update preference');
        if (enabled && !updateNotifications.state().enabled) {
            const now = Date.now();
            if (!updatePrompts.allows(now)) throw new Error('Повторите запрос позже');
            updatePrompts.take(now);
            const t = dict(uiLang());
            if (
                (await askNative(
                    {
                        type: 'question',
                        title: 'OWA Widget',
                        message: t.updatesAuto,
                        detail: t.updatesAutoHint,
                        buttons: [t.cancel, t.updatesEnable],
                        defaultId: 0,
                        cancelId: 0,
                        noLink: true,
                    },
                    settingsWin,
                )) !== 1
            )
                return;
        }
        updateNotifications.setEnabled(enabled);
    });
    handle(IPC.deferUpdate, (_e, version, skip) => updateNotifications.defer(version, skip));
    // All calendar writes share the same native confirmation and rate limits.
    const meetingGate = new MeetingGate();
    // A page that asks the directory more than this is not someone typing.
    const peopleLookups = new SlidingWindow(60, 60_000);

    handle(IPC.getSnapshot, (e) => snapshot(e.sender));
    handle(IPC.syncNow, () => syncCalendars('manual'));
    handle(IPC.getDetails, async (_e, id) => {
        if (service.settings.privacyMode) return { attendees: [] };
        const target = eventTarget(id);
        const revision = target.calendar.accountRevision;
        const details = await target.calendar.details(target.id);
        if (revision !== target.calendar.accountRevision)
            throw new Error('Аккаунт изменился: откройте карточку заново');
        if (service.settings.privacyMode) return { attendees: [] };
        // The description is served to the window, which makes its links clickable: the same links, and
        // only those, may be opened afterwards.
        if (details?.bodyText) for (const u of linksInText(details.bodyText)) allowLink(u);
        return details;
    });
    handle(IPC.getAttendeesForSearch, async (_e, raw) => {
        if (service.settings.privacyMode) return [];
        const { calendar, id } = eventTarget(raw);
        const revision = calendar.accountRevision;
        const attendees = await calendar.attendeesForSearch(id);
        if (revision !== calendar.accountRevision)
            throw new Error('Аккаунт изменился. Повторите поиск.');
        return service.settings.privacyMode ? [] : attendees;
    });
    handle(IPC.respond, (_e, raw, action) => {
        const { calendar, id } = eventTarget(raw);
        return calendar.respond(id, parseRsvpAction(action));
    });
    handle(IPC.openUrl, async (_e, url) => {
        const arg = parseUrlArg(url);
        const safe = arg ? safeUrl(arg) : null;
        if (safe && openableLinks.has(safe)) await openExternal(safe);
        else if (arg) log.warn('openUrl: refused a link the app did not hand to the window');
        hidePopup();
    });
    handle(IPC.copyText, (_e, text) => clipboard.writeText(parseClipboardText(text)));
    handle(IPC.meetingMenu, (e, id) => {
        if (service.settings.privacyMode) return;
        const eventId = parseId(id);
        const win = BrowserWindow.fromWebContents(e.sender);
        if (win && (win === popup || win === calendarWin)) openMeetingMenu(win, eventId);
    });
    handle(IPC.saveSettings, async (e, update, source) => {
        if (accounts) accountSettings(e);
        const { calendar, check } = calendarContext(e.sender, source);
        const next = calendar.serverChangeOf(update);
        if (
            next &&
            !(await confirmServerChange(next, BrowserWindow.fromWebContents(e.sender) ?? undefined))
        ) {
            throw new Error('Смена сервера отменена: адрес не изменён');
        }
        check();
        return calendar.applySettings(update as SettingsUpdate, async () => {
            const allowed = await confirmAuthenticationRetry(
                BrowserWindow.fromWebContents(e.sender) ?? undefined,
            );
            check();
            return allowed;
        });
    });
    handle(IPC.testConnection, async (e, update, source) => {
        if (accounts) accountSettings(e);
        const { calendar, check, checkSelection } = calendarContext(e.sender, source);
        const next = accounts ? null : calendar.serverChangeOf(update);
        if (
            next &&
            !(await confirmServerChange(next, BrowserWindow.fromWebContents(e.sender) ?? undefined))
        ) {
            return {
                ok: false,
                message: 'Проверка отменена: подключение к новому серверу не подтверждено',
            };
        }
        check();
        const result = await calendar.testConnection(
            update as SettingsUpdate,
            (progress) => {
                if (e.sender.isDestroyed()) return;
                try {
                    check();
                } catch {
                    return;
                }
                e.sender.send(IPC.connectionProgress, progress);
            },
            async () => {
                const allowed = await confirmAuthenticationRetry(
                    BrowserWindow.fromWebContents(e.sender) ?? undefined,
                );
                check();
                return allowed;
            },
        );
        checkSelection();
        return result;
    });
    handle(IPC.trustCertificate, async (e, fp, accountId) => {
        if (!isFingerprint(fp)) throw new Error('Недопустимый отпечаток');
        const registry = accounts;
        const target =
            registry && accountId !== undefined
                ? registry.calendar(registry.profile(accountId).id)
                : undefined;
        const context = target ? undefined : calendarContext(e.sender);
        const source = target ?? context!.calendar;
        const approved = await confirmCertificateTrust(source, fp, (options) =>
            askNative(options, BrowserWindow.fromWebContents(e.sender) ?? undefined),
        );
        context?.check();
        if (approved) await source.trustCertificate(approved);
    });
    handle(IPC.forgetCertificate, (e) => calendarFor(e.sender).forgetCertificate());
    handle(IPC.clearCache, (e) => calendarFor(e.sender).clearCache());
    // Notes are the person's own and stay on this computer: reading and writing them is local, and a
    // page that writes in a loop is slowed down rather than allowed to rewrite the encrypted file endlessly.
    handle(IPC.getNote, (_e, raw) => {
        if (service.settings.privacyMode) return '';
        const { calendar, id } = eventTarget(raw);
        return calendar.getNote(id);
    });
    handle(IPC.setNote, (_e, id, text) => {
        if (!noteWrites.allows(Date.now())) throw new Error('Слишком часто: подождите секунду');
        noteWrites.take(Date.now());
        if (typeof text !== 'string') throw new Error('Заметка должна быть текстом');
        const target = eventTarget(id);
        target.calendar.setNote(target.id, text);
    });
    handle(IPC.clearNotes, async (e) => {
        const { calendar, check } = calendarContext(e.sender);
        const count = calendar.noteIds().length;
        if (count === 0) return 0;
        const lang = uiLang();
        if (!app.isPackaged && process.env.OWA_E2E_AUTOCONFIRM === '1')
            return calendar.clearNotes(); // development build only, like the other confirmations
        const answer = await askNative({
            type: 'warning',
            title: 'OWA Widget',
            message:
                lang === 'en'
                    ? 'Delete meeting notes for the current account?'
                    : 'Удалить заметки к встречам текущего аккаунта?',
            detail:
                lang === 'en'
                    ? `Notes to delete: ${count}. This cannot be undone.`
                    : `Будет удалено заметок: ${count}. Это нельзя отменить.`,
            buttons: lang === 'en' ? ['Cancel', 'Delete'] : ['Отмена', 'Удалить'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        });
        if (answer !== 1) return 0;
        check();
        return calendar.clearNotes();
    });
    handle(IPC.openLog, () => shell.showItemInFolder(logPath()));
    handle(IPC.openSettings, () => openSettings());
    handle(IPC.openWelcome, () => openWelcome());
    // The window's own "closed" handler remembers the tour and opens the settings when they are needed.
    handle(IPC.finishWelcome, () => welcomeWin?.close());
    (accounts ?? service).on('settings', (_prev: AppSettings, next: AppSettings) => {
        if (next.privacyMode) pendingPrefill = null;
    });
    handle(IPC.openCreateMeeting, (e, prefill) => {
        if (service.settings.privacyMode) return;
        const fromAvailability = availabilityWin?.webContents === e.sender;
        if (fromAvailability) calendarFor(e.sender);
        openCreateMeeting(
            prefill === undefined || prefill === null ? undefined : parseCreatePrefill(prefill),
            (fromAvailability ? windowAccounts.get(e.sender)?.id : undefined) ??
                accounts?.primaryId,
        );
    });
    handle(IPC.getCreatePrefill, (e) =>
        !service.settings.privacyMode &&
        createWin &&
        BrowserWindow.fromWebContents(e.sender) === createWin
            ? pendingPrefill
            : null,
    );
    handle(IPC.resolvePeople, async (e, query, source) => {
        const q = parsePeopleQuery(query);
        if (!q || !peopleLookups.allows(Date.now())) return [];
        peopleLookups.take(Date.now());
        const { calendar, check } = calendarContext(e.sender, source);
        const people = await calendar.resolvePeople(q);
        check();
        return calendar.local.recent.keepNames(people);
    });
    // Only the settings page records combinations, so only it may let them go for a moment.
    handle(IPC.pauseHotkeys, (e, paused) => {
        if (BrowserWindow.fromWebContents(e.sender) === settingsWin) hotkeys.pause(paused === true);
    });
    // Local only: the people and places remembered for this account and the calendar already loaded.
    handle(IPC.getFrequent, (e) => {
        const calendar = calendarFor(e.sender);
        return calendar.settings.privacyMode
            ? { people: [], places: [] }
            : calendar.local.recent.frequent(calendar.events);
    });
    handle(IPC.forgetFrequent, (e) => calendarFor(e.sender).local.recent.forget());
    handle(IPC.createMeeting, async (e, input, source) => {
        try {
            const { calendar, check, id } = calendarContext(e.sender, source);
            const result = await meetingGate.submit(input, {
                confirm: (meeting) => {
                    check();
                    return confirmInvitations(meeting, id);
                },
                deliver: async (meeting) => {
                    check();
                    await calendar.createMeeting(meeting);
                    try {
                        check();
                        calendar.local.rememberMeeting(meeting, calendar.events);
                    } catch (error) {
                        log.warn(`recent: not saved: ${describeError(error)}`);
                    }
                },
            });
            log.info(
                `createMeeting: ${result.status}${result.status === 'created' ? `, ${result.invited} invited` : ''}`,
            );
            return result;
        } catch (cause) {
            // Counts and kinds only: what failed may quote what the person typed (an address), which is never logged.
            log.warn(
                `createMeeting: failed (${cause instanceof OwaError ? `${cause.kind}${cause.status ? `, HTTP ${cause.status}` : ''}` : 'refused'})`,
            );
            throw cause;
        }
    });
    handle(IPC.openEditMeeting, async (_e, id) => {
        if (service.settings.privacyMode) return;
        const target = eventTarget(id);
        const before = await target.calendar.meetingBefore(target.id, true);
        if (service.settings.privacyMode) return;
        const event = calendarEvents().find((item) => item.id === id);
        if (!event) throw new Error(STALE_MEETING_MESSAGE);
        openCreateMeeting(
            {
                editId: event.id,
                editRecurring: before.occurrence === true,
                editChangeKey: before.occurrence ? before.changeKey : undefined,
                title: before.title,
                start: before.start,
                end: before.end,
                location: before.location,
                body: before.body,
                attendees: before.requiredAttendees,
                optional: before.optionalAttendees,
            },
            event.accountId,
        );
    });
    handle(IPC.editMeeting, async (e, input, expectedChangeKey) => {
        try {
            // Everything a change needs is worked out inside the gate: what the meeting is now, what differs,
            // and who would be told — so a window cannot describe a change that was never made.
            const result = await meetingGate.run(async () => {
                const after = parseEditMeeting(input, new Date());
                const { calendar, id } = eventTarget(after.id);
                const context = calendarContext(e.sender);
                if (calendar !== context.calendar) throw new Error('Аккаунт встречи изменился');
                const before = await calendar.meetingBefore(id, true);
                after.id = id;
                if (
                    (before.occurrence || expectedChangeKey !== undefined) &&
                    (!before.occurrence ||
                        typeof expectedChangeKey !== 'string' ||
                        expectedChangeKey !== before.changeKey)
                )
                    throw new Error(STALE_MEETING_MESSAGE);
                const fields = changedFields(before, after);
                if (!fields.length) throw new Error('Во встрече ничего не изменилось');
                // Everyone who is invited now, plus anyone being removed: the server tells them all.
                const told = new Set(
                    [
                        ...before.requiredAttendees,
                        ...before.optionalAttendees,
                        ...after.requiredAttendees,
                        ...after.optionalAttendees,
                    ].map((a) => a.toLowerCase()),
                );
                const invited = after.requiredAttendees.length + after.optionalAttendees.length;
                return {
                    recipients: told.size,
                    confirm: () => confirmChange(before, after, fields),
                    deliver: async () => {
                        context.check();
                        await calendar.updateMeeting(before, after, fields);
                        return { status: 'updated', invited };
                    },
                };
            });
            log.info(`editMeeting: ${result.status}`);
            return result;
        } catch (cause) {
            log.warn(
                `editMeeting: failed (${cause instanceof OwaError ? `${cause.kind}${cause.status ? `, HTTP ${cause.status}` : ''}` : 'refused'})`,
            );
            throw cause;
        }
    });
    // An answer with words: the same gate as every other mail to other people (one at a time, limits,
    // a native confirmation of the exact text), with the organizer as the one recipient.
    handle(IPC.replyToMeeting, async (_e, raw) => {
        try {
            const result = await meetingGate.run(async () => {
                const reply = parseMeetingReply(raw);
                const { calendar, id } = eventTarget(reply.eventId);
                const revision = calendar.accountRevision;
                const event = calendar.replyTarget(id);
                return {
                    recipients: 1,
                    confirm: () => confirmReply(event, reply),
                    deliver: async () => {
                        if (calendar.accountRevision !== revision)
                            throw new Error('Аккаунт изменился');
                        await calendar.respond(id, reply.action, replyBody(event, reply, uiLang()));
                        return { status: 'replied', invited: 1 };
                    },
                };
            });
            log.info(`replyToMeeting: ${result.status}`);
            return result;
        } catch (e) {
            log.warn(
                `replyToMeeting: failed (${e instanceof OwaError ? `${e.kind}${e.status ? `, HTTP ${e.status}` : ''}` : 'refused'})`,
            );
            throw e;
        }
    });
    handle(IPC.cancelMeeting, async (_e, id) => {
        try {
            const result = await meetingGate.run(async () => {
                const target = eventTarget(id);
                const revision = target.calendar.accountRevision;
                const before = await target.calendar.meetingBefore(target.id);
                const count = before.requiredAttendees.length + before.optionalAttendees.length;
                return {
                    recipients: count,
                    confirm: () => confirmCancellation(before, count),
                    deliver: async () => {
                        if (target.calendar.accountRevision !== revision)
                            throw new Error('Аккаунт изменился');
                        await target.calendar.cancelMeeting(before);
                        return { status: 'cancelledMeeting', invited: count };
                    },
                };
            });
            log.info(`cancelMeeting: ${result.status}`);
            return result;
        } catch (e) {
            log.warn(
                `cancelMeeting: failed (${e instanceof OwaError ? `${e.kind}${e.status ? `, HTTP ${e.status}` : ''}` : 'refused'})`,
            );
            throw e;
        }
    });
    handle(IPC.openAvailability, () => openAvailability());
    handle(IPC.openCalendar, (_e, raw) => {
        const selection = parseCalendarSelection(raw);
        if (selection.eventId && !calendarEvents().some((event) => event.id === selection.eventId))
            throw new Error('Встреча не найдена: обновите календарь');
        openCalendar(selection);
    });
    handle(IPC.getCalendarSelection, () => pendingCalendarSelection);
    // Validated here, whatever the page sent: at most 20 plain addresses, a window of at most 14 days.
    handle(IPC.getAvailability, async (e, raw, source) => {
        if (service.settings.privacyMode)
            throw new Error('Availability unavailable in privacy mode');
        const request = parseAvailabilityRequest(raw);
        const { calendar, check } = calendarContext(e.sender, source);
        const revision = calendarRevision();
        const result = await (accounts
            ? accounts.availability(calendar, request)
            : calendar.availability(request));
        check();
        if (service.settings.privacyMode || revision !== calendarRevision())
            throw new Error('Аккаунты изменились: повторите поиск');
        return result;
    });
    handle(IPC.openStats, () => openStats());
    // Validated here, whatever the page sent: a period of at most 60 days, not far from today.
    handle(IPC.getStatsEvents, async (e, request, source) => {
        if (service.settings.privacyMode) throw new Error('Statistics unavailable in privacy mode');
        const { calendar, check } = calendarContext(e.sender, source);
        const result = await calendar.statsEvents(parseStatsRequest(request));
        check();
        if (service.settings.privacyMode) throw new Error('Account or privacy mode changed');
        return result;
    });
    handle(IPC.exportMeetingStats, (e, days) => {
        if (!statsWin || BrowserWindow.fromWebContents(e.sender) !== statsWin)
            throw new Error('Open the statistics window to export');
        const { check } = calendarContext(e.sender);
        return exportStats(days, statsWin, () => {
            try {
                check();
                return !service.settings.privacyMode;
            } catch {
                return false;
            }
        });
    });
    handle(IPC.closeWindow, (e) => {
        const win = BrowserWindow.fromWebContents(e.sender);
        if (win === popup) hidePopup();
        else win?.close();
    });
    handle(IPC.quit, () => app.quit());
    handle(IPC.getReminder, () => reminderWindow.payload());
    handle(IPC.snoozeReminder, (_e, minutes) => {
        if (reminderWindow.events) reminders.snooze(reminderWindow.events, parseMinutes(minutes));
        reminderWindow.close();
    });
    listen(IPC.resizePopup, (e, height) => {
        const h = parseHeight(height);
        const win = BrowserWindow.fromWebContents(e.sender);
        if (h !== null && win && win === reminderWindow.window) fitReminder(win, h);
    });
}

// ---------- Lifecycle ----------

app.on('second-instance', (_e, _argv, _cwd, data) => {
    // Whatever a second launch sends is only a hint: read as plain values, never trusted for more.
    const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const other = {
        version: typeof d.version === 'string' ? d.version.slice(0, 32) : undefined,
        attempt: typeof d.attempt === 'number' ? d.attempt : 0,
    };
    if (other.version && other.version !== VERSION) {
        // A different build wants to take over: let it, instead of making the person hunt for the tray icon.
        log.info(`another build (${other.version}) is starting; this instance (${VERSION}) quits`);
        app.quit();
        return;
    }
    if (!other.attempt) showPopup();
});
app.on('window-all-closed', () => {
    /* keep running in the tray */
});
app.on('before-quit', () => {
    quitting = true;
});
app.on('will-quit', () => {
    trayPulse.stop();
    hotkeys.stop();
    updateNotifications?.stop();
    reminders?.stop();
    (accounts ?? service)?.stop();
    rmSync(instanceFile(), { force: true });
});

app.on('web-contents-created', (_e, contents) => hardenWebContents(contents));

void app.whenReady().then(async () => {
    const lock = await acquireSingleInstance();
    if (lock === 'same') {
        app.exit(0); // the running copy has shown its popup
        return;
    }
    if (lock === 'busy') {
        dialog.showMessageBoxSync({
            type: 'info',
            title: 'OWA Widget',
            message: 'OWA Widget уже запущен',
            detail:
                'Работающая копия не ответила на просьбу завершиться (так бывает с версиями до 0.1.6). ' +
                'Закройте её: иконка в области уведомлений (возможно, под стрелкой «^») → правая кнопка → «Выход», ' +
                'или завершите «OWA Widget.exe» в диспетчере задач. Затем запустите приложение снова.',
            buttons: ['Понятно'],
            noLink: true,
        });
        app.exit(0);
        return;
    }
    log.info(
        `start: OWA Widget ${VERSION}, electron ${process.versions.electron}, ${process.platform} ${process.arch}, packaged=${app.isPackaged}${DEMO ? ', demo' : ''}`,
    );
    Menu.setApplicationMenu(null); // no default menu: no Reload/DevTools accelerators in any window
    installRendererProtocol();
    hardenSession();
    const firstRun = isFirstRun();
    const lifecycle = initializeCalendarRuntime();
    nativeTheme.themeSource = service.settings.theme;

    registerIpc();

    tray = new Tray(placeholderIcon());
    tray.setToolTip('OWA Widget');
    tray.on('click', togglePopup);
    updateTrayMenu();

    lifecycle.on('changed', broadcast);
    // The icon follows the clock: once the calendar is known, whenever it changes, and every few seconds.
    lifecycle.on('changed', () => refreshTray());
    setInterval(() => refreshTray(), 15_000);
    refreshTray();
    lifecycle.on('changes', notifyChanges);
    lifecycle.on('cacheCleared', () => toldChanges.clear());
    const forgetOpenMeetings = (id?: string) => {
        // No selected card, search result, reminder or draft from the previous identity stays on screen.
        cancelPopupRelease();
        if (!id || (createWin && windowAccounts.get(createWin.webContents)?.id === id))
            pendingPrefill = null;
        if (
            !id ||
            (pendingCalendarSelection?.eventId &&
                !calendarEvents().some((event) => event.id === pendingCalendarSelection?.eventId))
        )
            pendingCalendarSelection = null;
        if (id) dropAccountNotifications(id);
        else {
            reminderWindow.close();
            activeReminderToast = undefined;
            closeAllToasts();
        }
        for (const win of [
            popup,
            calendarWin,
            createWin,
            availabilityWin,
            statsWin,
            mail?.window,
        ]) {
            if (
                win &&
                !win.isDestroyed() &&
                (!id || windowAccounts.get(win.webContents)?.id === id)
            )
                win.close();
        }
        openableLinks.clear();
        linkedEvents = undefined;
        if (!id) reminders?.reset();
        refreshMini();
    };
    lifecycle.on('accountChanged', accounts ? forgetOpenMeetings : () => forgetOpenMeetings());
    accounts?.on('removed', (id: string, owner: string) => {
        extras.forget(owner);
        forgetOpenMeetings(id);
    });
    readTaskbarTheme();
    nativeTheme.on('updated', readTaskbarTheme);
    lifecycle.on('settings', (prev: AppSettings, next: AppSettings) => {
        if (!prev.privacyMode && next.privacyMode) {
            activeReminderToast = undefined;
            closeAllToasts();
        }
        nativeTheme.themeSource = next.theme;
        if (prev.popupSize !== next.popupSize && popup) {
            const { width, height } = popupSize(next.popupSize);
            popup.setSize(width, height);
        }
        applyLoginItem();
        refreshTray();
        hotkeys.apply(next.hotkeys);
    });
    lifecycle.start();
    refreshMini();
    updateNotifications.start();
    hotkeys.apply(service.settings.hotkeys);
    mcp = await createAppMcp(
        service,
        async (options) => (await askNative(options, settingsWin ?? undefined)) === 1,
        () => uiLang() === 'en',
        accounts,
    );

    reminders = new ReminderScheduler(decoratedEvents, reminderMinutesForEvents, showReminder, {
        missed: (events) => recordReminders(events, 'missed'),
        recorded: recordedReminders,
        previousDecision: previousReminderDecisions(),
        persistence: DEMO
            ? undefined
            : {
                  load: () => loadReminderState(reminderStorageOwner()),
                  save: (state) => saveReminderState(reminderStorageOwner(), state),
              },
    });
    reminders.start();

    applyLoginItem();

    powerMonitor.on('resume', () => {
        reminders.tick();
        setTimeout(() => {
            void syncCalendars('auto').then(() => reminders.tick());
            void updateNotifications.tick();
        }, 5000);
    });
    powerMonitor.on('unlock-screen', () => {
        void syncCalendars('auto');
    });

    // Smoke test for CI / local checks: render the popup through the real preload bridge, save a PNG, exit.
    if (!app.isPackaged && process.env.OWA_SMOKE_SHOT) {
        const out = process.env.OWA_SMOKE_SHOT;
        setTimeout(async () => {
            try {
                showPopup();
                await sleep(2500);
                writeFileSync(out, (await popup!.webContents.capturePage()).toPNG());
                const popupOk =
                    ((await popup!.webContents.executeJavaScript(
                        '!!document.querySelector(".popup")',
                    )) as unknown) === true;
                openSettings();
                await sleep(2500);
                writeFileSync(
                    `${out.replace(/\.png$/i, '')}-settings.png`,
                    (await settingsWin!.webContents.capturePage()).toPNG(),
                );
                const settingsOk =
                    ((await settingsWin!.webContents.executeJavaScript(
                        '!!document.querySelector(".settings")',
                    )) as unknown) === true;
                openCreateMeeting();
                await sleep(2500);
                writeFileSync(
                    `${out.replace(/\.png$/i, '')}-create.png`,
                    (await createWin!.webContents.capturePage()).toPNG(),
                );
                const createOk =
                    ((await createWin!.webContents.executeJavaScript(
                        '!!document.querySelector(".create")',
                    )) as unknown) === true;
                openAvailability();
                await sleep(2500);
                writeFileSync(
                    `${out.replace(/\.png$/i, '')}-availability.png`,
                    (await availabilityWin!.webContents.capturePage()).toPNG(),
                );
                const availabilityOk =
                    ((await availabilityWin!.webContents.executeJavaScript(
                        '!!document.querySelector(".avail")',
                    )) as unknown) === true;
                openStats();
                await sleep(2500);
                writeFileSync(
                    `${out.replace(/\.png$/i, '')}-stats.png`,
                    (await statsWin!.webContents.capturePage()).toPNG(),
                );
                const statsOk =
                    ((await statsWin!.webContents.executeJavaScript(
                        '!!document.querySelector(".stats")',
                    )) as unknown) === true;
                openCalendar({
                    day: calendarDateValue(new Date()),
                    eventId: service.events.find((event) => !event.isAllDay)?.id,
                });
                await sleep(2500);
                writeFileSync(
                    `${out.replace(/\.png$/i, '')}-calendar.png`,
                    (await calendarWin!.webContents.capturePage()).toPNG(),
                );
                const calendarOk =
                    ((await calendarWin!.webContents.executeJavaScript(
                        '!!document.querySelector(".calendar-view") && !!document.querySelector(".calendar-inspector .detail")',
                    )) as unknown) === true;
                const calendarMaximized = calendarWin!.isMaximized();
                const metrics = app
                    .getAppMetrics()
                    .map(
                        (m) =>
                            `${m.type}${m.name ? `(${m.name})` : ''}=${Math.round(m.memory.workingSetSize / 1024)}MB`,
                    );
                const total = Math.round(
                    app.getAppMetrics().reduce((a, m) => a + m.memory.workingSetSize, 0) / 1024,
                );
                // eslint-disable-next-line no-console -- Development-only smoke output is consumed by CI and must remain visible in the job log.
                console.log(`SMOKE memory total=${total}MB ${metrics.join(' ')}`);
                const all =
                    popupOk &&
                    settingsOk &&
                    createOk &&
                    availabilityOk &&
                    statsOk &&
                    calendarOk &&
                    calendarMaximized;
                // eslint-disable-next-line no-console -- Development-only smoke output is consumed by CI and must remain visible in the job log.
                console.log(
                    `SMOKE ${all ? 'ok' : 'FAIL'} popup=${popupOk} settings=${settingsOk} create=${createOk} availability=${availabilityOk} stats=${statsOk} calendar=${calendarOk} maximized=${calendarMaximized} tray-tooltip="${lastTooltip.replaceAll('\n', ' | ')}" events=${service.events.length}`,
                );
                app.exit(all ? 0 : 1);
            } catch (e) {
                // eslint-disable-next-line no-console -- Development-only smoke output is consumed by CI and must remain visible in the job log.
                console.log(`SMOKE FAIL ${describeError(e)}`);
                app.exit(1);
            }
        }, 1500);
        return;
    }

    // First launch: show the prefilled server address so the person can confirm or change it, and say
    // where the app lives, because Windows 11 hides new tray icons behind the "^" overflow button.
    const setupNeeded = (firstRun || !calendarFor().settings.account.serverUrl) && !DEMO;
    // The very first launch starts with the four-step tour; its last step opens the settings. Someone
    // who skips it lands in the settings all the same, because without a server there is nothing to show.
    // Only a genuinely first launch: an update must not greet people who have been using the app for weeks.
    if (firstRun && !service.settings.welcomeDone && !DEMO) openWelcome();
    else if (setupNeeded) openSettingsForSetup();
    else if (!process.argv.includes('--hidden')) {
        // A launch the person started themselves (not the one at sign-in) opens the widget.
        showPopup();
    }
    if (firstRun && process.platform === 'win32') {
        tray.displayBalloon({
            iconType: 'info',
            title: 'OWA Widget работает',
            content:
                'Приложение живёт в области уведомлений (иконка может быть под стрелкой «^»). Закрытие окна его не завершает: «Выход» — в меню иконки или в настройках.',
        });
    } else if (!process.argv.includes('--hidden') && !app.isPackaged) showPopup();
});
