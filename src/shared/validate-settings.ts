import { sanitizeHotkeys } from './hotkeys';
import { MAIL_SIGNATURE_LIMIT } from './mail-fields';
import { POSITIONS, SOUND_OPTIONS } from './reminder-options';
import { MAX_SERVER_URL_LENGTH, serverKey } from './server-url';
import { TRAY_MODES } from './settings-types';
import { clean } from './text';
import { type AppSettings, type SettingsUpdate } from './types';
import { bool, intIn, isObj, oneOf, text } from './validation-fields';

const THEMES = ['system', 'light', 'dark'] as const;

const LANGS = ['system', 'ru', 'en'] as const;

const SIZES = ['compact', 'regular', 'large'] as const;

const REMINDER_STYLES = ['auto', 'system', 'window'] as const;

/** Chromium's certificate fingerprint: "sha256/" + base64 of 32 bytes. */
export const FINGERPRINT_RE = /^sha256\/[A-Za-z0-9+/]{43}=$/;

// A truncated server address could identify a different host or port.
const serverText = (v: unknown) =>
    typeof v === 'string' && v.length <= MAX_SERVER_URL_LENGTH ? v.trim() : '';

export function isFingerprint(v: unknown): v is string {
    return typeof v === 'string' && FINGERPRINT_RE.test(v);
}

/** Goes into letters as it is, so what a letter cannot be sent with is dropped. */
function signature(value: unknown, fallback: string) {
    if (typeof value !== 'string') return fallback;
    const lines = clean(value.replaceAll(/\r\n?/g, '\n'), MAIL_SIGNATURE_LIMIT);
    // Lone surrogates too: the limit may cut a pair in half.
    return lines.replaceAll(/[\uFFFE\uFFFF\uD800-\uDFFF]/gu, '');
}

/** Rebuilds settings from untrusted input: unknown keys vanish, numbers are clamped. */
export function sanitizeSettings(raw: unknown, base: AppSettings): AppSettings {
    const r = isObj(raw) ? raw : {};
    const a = isObj(r.account) ? r.account : {};
    return {
        account: {
            serverUrl: serverText(a.serverUrl),
            useWindowsAuth: true, // recomputed by the main process from login + password
            username: text(a.username, 256).trim(),
            // Decided by the main process, never by the renderer.
            hasPassword: base.account.hasPassword,
            trustedCertFingerprint: base.account.trustedCertFingerprint,
            trustedCertHost: base.account.trustedCertHost,
        },
        // A 1 ms or NaN interval would hammer the server and lock the domain account.
        syncIntervalMinutes: intIn(r.syncIntervalMinutes, 1, 24 * 60, base.syncIntervalMinutes),
        reminderMinutes: intIn(r.reminderMinutes, -1, 60, base.reminderMinutes),
        ...workday(r, base),
        notifyChanges: bool(r.notifyChanges, base.notifyChanges),
        changePanel: bool(r.changePanel, base.changePanel ?? false),
        reminderPosition: oneOf(
            r.reminderPosition,
            POSITIONS,
            base.reminderPosition ?? 'bottom-right',
        ),
        reminderSound: oneOf(r.reminderSound, SOUND_OPTIONS, base.reminderSound ?? 'default'),
        reminderStyle: oneOf(r.reminderStyle, REMINDER_STYLES, base.reminderStyle),
        privacyMode: bool(r.privacyMode, base.privacyMode),
        mailEnabled: bool(r.mailEnabled, base.mailEnabled ?? false),
        mailMarkRead: bool(r.mailMarkRead, base.mailMarkRead ?? true),
        mailNotify: bool(r.mailNotify, base.mailNotify ?? true),
        mailTray: bool(r.mailTray, base.mailTray ?? true),
        mailSignature: signature(r.mailSignature, base.mailSignature ?? ''),
        hotkeys: sanitizeHotkeys(r.hotkeys, base.hotkeys),
        showFreeTime: bool(r.showFreeTime, base.showFreeTime),
        welcomeDone: bool(r.welcomeDone, base.welcomeDone),
        launchAtLogin: bool(r.launchAtLogin, base.launchAtLogin),
        theme: oneOf(r.theme, THEMES, base.theme),
        language: oneOf(r.language, LANGS, base.language),
        trayMode: oneOf(r.trayMode, TRAY_MODES, base.trayMode ?? 'smart'),
        popupSize: oneOf(r.popupSize, SIZES, base.popupSize),
        showSearchButton: bool(r.showSearchButton, base.showSearchButton),
        showCreateMeetingButton: bool(r.showCreateMeetingButton, base.showCreateMeetingButton),
        showFindTimeButton: bool(r.showFindTimeButton, base.showFindTimeButton),
        showRefreshButton: bool(r.showRefreshButton, base.showRefreshButton),
        showStatsButton: bool(r.showStatsButton, base.showStatsButton),
    };
}

/** The certificate pin as stored on disk: only the main process writes it, so it is read back here, not from the page. */
export function readStoredPin(
    raw: unknown,
): Pick<AppSettings['account'], 'trustedCertFingerprint' | 'trustedCertHost'> {
    const a = isObj(raw) && isObj(raw.account) ? raw.account : {};
    const host = serverText(a.trustedCertHost).toLowerCase();
    // The pin is bound to the exact server origin (`host` or `host:port`), never a bare partial name.
    return isFingerprint(a.trustedCertFingerprint) && host && serverKey(host) === host
        ? { trustedCertFingerprint: a.trustedCertFingerprint, trustedCertHost: host }
        : {};
}

/** Start before end, both on the hour; anything else falls back to the current values. */
function workday(
    r: Record<string, unknown>,
    base: AppSettings,
): Pick<AppSettings, 'workdayStartHour' | 'workdayEndHour'> {
    const start = intIn(r.workdayStartHour, 0, 23, base.workdayStartHour);
    const end = intIn(r.workdayEndHour, 1, 24, base.workdayEndHour);
    return start < end
        ? { workdayStartHour: start, workdayEndHour: end }
        : { workdayStartHour: base.workdayStartHour, workdayEndHour: base.workdayEndHour };
}

export function sanitizeUpdate(raw: unknown, base: AppSettings): SettingsUpdate {
    const r = isObj(raw) ? raw : {};
    const password = typeof r.password === 'string' ? r.password.slice(0, 1024) : undefined;
    return { settings: sanitizeSettings(r.settings, base), password };
}
