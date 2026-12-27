import { type Hotkeys } from './hotkeys';
import { type PopupToolbarSettings } from './popup-toolbar';
import { type ReminderPosition, type ReminderSound } from './reminder-options';

export type SyncPhase = 'idle' | 'syncing' | 'ok' | 'error' | 'notConfigured';

/** A server certificate Windows rejected: what the person needs to decide whether to trust it. */
export interface CertInfo {
    host: string;
    /** "sha256/…" as Chromium reports it. */
    fingerprint: string;
    issuer: string;
    subject: string;
    /** ISO date the certificate expires. */
    validTo: string;
    /** Why Windows rejected it, in words. */
    reason: string;
}

export interface SyncState {
    phase: SyncPhase;
    /** ISO time of the last successful sync. */
    lastSuccess?: string;
    /** The latest Exchange result could not be saved for offline use. */
    cacheWriteFailed?: boolean;
    /** Human-readable error for the footer. */
    error?: string;
    /** Error category so the UI can offer the right fix. */
    errorKind?: 'auth' | 'network' | 'certificate' | 'server' | 'other';
    /** The rejected certificate, for "trust this server". */
    untrustedCert?: CertInfo;
}

export type ThemePref = 'system' | 'light' | 'dark';

export type LanguagePref = 'system' | 'ru' | 'en';

export const TRAY_MODES = ['smart', 'countdown', 'status'] as const;
export type TrayMode = (typeof TRAY_MODES)[number];

export type PopupSize = 'compact' | 'regular' | 'large';

export interface AccountSettings {
    serverUrl: string;
    /** Derived, never chosen: the signed-in Windows account (Kerberos/NTLM SSO) is used when no login and password are stored. */
    useWindowsAuth: boolean;
    /** DOMAIN\login or login@domain; used for forms login and explicit NTLM. */
    username: string;
    /** Only whether a password is stored; the password itself never reaches the renderer. */
    hasPassword: boolean;
    /**
     * A certificate the person chose to trust in the native dialog, bound to one host and port
     * (`host[:port]`). Owned by the main process: the settings page can only ask to forget it.
     */
    trustedCertFingerprint?: string;
    trustedCertHost?: string;
}

export type ReminderStyle = 'auto' | 'system' | 'window';

export interface AppSettings extends PopupToolbarSettings {
    account: AccountSettings;
    syncIntervalMinutes: number;
    /** Minutes before start to show the reminder; -1 disables reminders. */
    reminderMinutes: number;
    /** Hours the day timeline shows by default (meetings outside them widen the view). 0–23 and 1–24. */
    workdayStartHour: number;
    workdayEndHour: number;
    /** A Windows notification when a meeting is moved or cancelled, or a new invitation arrives. */
    notifyChanges: boolean;
    changePanel?: boolean;
    /** Where the "meeting starts soon" reminder appears: a Windows notification with buttons, or the widget's own window. */
    reminderStyle: ReminderStyle;
    reminderSound?: ReminderSound;
    reminderPosition?: ReminderPosition;
    launchAtLogin: boolean;
    theme: ThemePref;
    language: LanguagePref;
    popupSize: PopupSize;
    trayMode?: TrayMode;
    /** The short tour has been seen (or skipped): it opens by itself only once. */
    welcomeDone: boolean;
    privacyMode: boolean;
    mailEnabled: boolean;
    /** Opening a message in the mail window marks it read. */
    mailMarkRead: boolean;
    /** A Windows notification about new mail. */
    mailNotify: boolean;
    /** The unread mail block of the tray popup. */
    mailTray: boolean;
    /** Added under new letters and answers of the mail window. */
    mailSignature: string;
    /** System-wide key combinations ('' = off): join the current meeting, open the widget, new meeting. */
    hotkeys: Hotkeys;
    /** Free windows and long runs of meetings on the day view. */
    showFreeTime: boolean;
}

export interface SettingsUpdate {
    settings: AppSettings;
    /** New password; undefined keeps the stored one, '' clears it. */
    password?: string;
}

export interface SaveResult {
    /** The stored password belonged to the previous server and was removed: the person has to enter it again. */
    passwordRemoved: boolean;
}

export type DiagnosticStage = 'server' | 'certificate' | 'auth' | 'calendar';

export type DiagnosticStatus = 'pending' | 'running' | 'passed' | 'failed' | 'skipped';

export interface ConnectionDiagnostics {
    checkedAt: string;
    stages: Record<DiagnosticStage, DiagnosticStatus>;
    errorKind?: SyncState['errorKind'];
    httpStatus?: number;
    errorCode?: string;
}

export interface SupportReport {
    format: 1;
    version: string;
    platform: string;
    arch: string;
    generatedAt: string;
    demo: boolean;
    connection?: ConnectionDiagnostics;
    sync: Pick<SyncState, 'phase' | 'lastSuccess' | 'errorKind'>;
}

export interface UpdateCheckResult {
    status: 'current' | 'available';
    currentVersion: string;
    latestVersion: string;
}

export interface ConnectionTestResult {
    diagnostics?: ConnectionDiagnostics;
    ok: boolean;
    message: string;
    eventCount?: number;
    /** Set when the test failed on the certificate, so the page can offer to trust it. */
    untrustedCert?: CertInfo;
}
