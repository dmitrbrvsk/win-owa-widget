import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CalendarAccounts } from '../src/main/calendar-accounts';
import { syncLoginItem } from '../src/main/preference-ipc';
import { DEFAULT_SETTINGS, saveSettings } from '../src/main/store';
import { loadUpdatePreferences, saveUpdatePreferences } from '../src/main/update-preference-store';
import { updatePreferences } from '../src/shared/update-notice';

const native = vi.hoisted(() => ({ profile: '', setLoginItemSettings: vi.fn(), isPackaged: true }));
vi.mock('electron', () => ({
    app: { ...native, getPath: () => native.profile },
    safeStorage: { isEncryptionAvailable: () => false },
}));

beforeEach(() => {
    native.profile = mkdtempSync(nodePath.join(tmpdir(), 'owa-consent-'));
});
afterEach(() => {
    rmSync(native.profile, { recursive: true, force: true });
    vi.clearAllMocks();
});

it.each([true, false])(
    'keeps saved preference %s from legacy settings through accounts.json and restart',
    (enabled) => {
        saveSettings({ ...DEFAULT_SETTINGS, launchAtLogin: enabled, welcomeDone: true });
        saveUpdatePreferences(updatePreferences({ enabled, lastAttempt: 123 }));
        const first = new CalendarAccounts();
        expect(first.empty.settings.launchAtLogin).toBe(enabled);
        first.empty.setPrivacyMode(true);
        const next = new CalendarAccounts();
        expect(next.empty.settings).toMatchObject({
            privacyMode: true,
            launchAtLogin: enabled,
            welcomeDone: true,
        });
        expect(loadUpdatePreferences()).toMatchObject({ enabled, lastAttempt: 123 });
    },
);

it('persists the selected startup option in a fresh profile and does not repeat the tour', () => {
    const first = new CalendarAccounts();
    expect(first.empty.settings.launchAtLogin).toBe(false);
    first.on('settings', (prev, next) => syncLoginItem(prev.launchAtLogin, next.launchAtLogin));
    first.empty.setPrivacyMode(true);
    expect(native.setLoginItemSettings).not.toHaveBeenCalled();
    first.empty.setLaunchAtLogin(true);
    first.empty.markWelcomeDone();
    const next = new CalendarAccounts();
    expect(next.empty.settings).toMatchObject({ launchAtLogin: true, welcomeDone: true });
    expect(native.setLoginItemSettings).toHaveBeenCalledExactlyOnceWith({
        openAtLogin: true,
        args: ['--hidden'],
    });
    syncLoginItem(true, true);
    expect(native.setLoginItemSettings).toHaveBeenCalledOnce();
    syncLoginItem(true, false);
    expect(native.setLoginItemSettings).toHaveBeenLastCalledWith({
        openAtLogin: false,
        args: ['--hidden'],
    });
});

it('requires a valid opt-in when the update file is missing, malformed or unreadable', () => {
    expect(loadUpdatePreferences().enabled).toBe(false);
    for (const text of ['{', '{}', '{"enabled":"true"}', ' '.repeat(4100)]) {
        writeFileSync(nodePath.join(native.profile, 'update-preferences.json'), text);
        expect(loadUpdatePreferences().enabled).toBe(false);
    }
});
