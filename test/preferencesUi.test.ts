// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Settings } from '../src/renderer/settings';

import { choose, demo, element, press, tick } from './demoScreen';
import { click, key, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

async function settings() {
    const { api, snap } = await demo('lang=en&hotkey=busy');
    snap.selectedAccountId = 'work';
    await render(h(Settings, { snap }));
    return { api, snap };
}
it('saves reminder, display, workday and toolbar preferences together', async () => {
    // Arrange
    const { api, snap } = await settings();
    const before = snap.settings;

    // Act
    await choose('select', '10');
    await choose('select', 'window', 1);
    await choose('select', '15', 4);
    await choose('select', '9', 5);
    await choose('select', '18', 6);
    await choose('select', 'dark', 7);
    await choose('select', 'ru', 8);
    await choose('select', 'large', 9);
    await choose('[aria-label="Reminder sound"]', 'glass');
    await choose('[aria-label="Reminder window position"]', 'top-left');
    await choose('[aria-label="Tray icon"]', 'status');
    await press('.switch');
    await press('.switch', 1);
    await press('.switch', 2);
    // Turning mail on reveals its three other switches, so free time comes after them.
    await press('.switch', 6);
    await click('Save');
    const saved = await api.getSnapshot();
    await tick(3000);

    // Assert
    expect(saved.settings).toMatchObject({
        reminderMinutes: 10,
        reminderStyle: 'window',
        syncIntervalMinutes: 15,
        workdayStartHour: 9,
        workdayEndHour: 18,
        reminderSound: 'glass',
        reminderPosition: 'top-left',
        trayMode: 'status',
        theme: 'dark',
        language: 'ru',
        popupSize: 'large',
        notifyChanges: !before.notifyChanges,
        launchAtLogin: !before.launchAtLogin,
        showFreeTime: !before.showFreeTime,
    });
});

it('validates the calendar address before accepting Enter', async () => {
    // Arrange
    const { api } = await settings();
    const save = vi.spyOn(api, 'saveSettings');
    const address = element<HTMLInputElement>('input[placeholder="mail.company.ru"]');

    // Act
    await typeText(address, 'https://');
    await key(address, 'Enter');
    const invalid = address.classList.contains('bad');
    await typeText(address, 'mail.example.org');
    await key(address, 'Enter');
    await tick(3100);

    // Assert
    expect(invalid).toBe(true);
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].settings.account.serverUrl).toBe('mail.example.org');
});

it('clears local notes and cache and reports completion temporarily', async () => {
    // Arrange
    const { api } = await settings();
    await api.setNote('review', 'Follow up');
    const clear = vi.spyOn(api, 'clearCache');

    // Act
    await click(t.notesDelete);
    await click(t.clearCache);
    const notice = document.body.textContent;
    const note = await api.getNote('review');
    await tick(4100);

    // Assert
    expect(note).toBe('');
    expect(clear).toHaveBeenCalledOnce();
    expect(notice).toContain(t.notesDeleted(1));
    expect(notice).toContain(t.cacheCleared);
    expect(document.body.textContent).not.toContain(t.cacheCleared);
});

it.each([
    ['clearNotes', t.notesDelete],
    ['clearCache', t.clearCache],
    ['saveSettings', 'Save'],
    ['setPrivacyMode', t.privacyOn],
    ['forgetFrequent', 'Forget frequent people'],
] as const)('displays errors from %s', async (method, label) => {
    // Arrange
    const { api } = await settings();
    vi.spyOn(api, method).mockRejectedValue(new Error('operation failed'));

    // Act
    await click(label);

    // Assert
    expect(document.body.textContent).toContain('operation failed');
});

it('checks the connection, opens the log and distinguishes close from quit', async () => {
    // Arrange
    const { api } = await settings();
    const check = vi.spyOn(api, 'testConnection');
    const log = vi.spyOn(api, 'openLog');
    const close = vi.spyOn(api, 'closeWindow');
    const quit = vi.spyOn(api, 'quit');

    // Act
    await click('Test connection');
    await tick();
    await click('Open log folder');
    await click(t.close);
    const early = quit.mock.calls.length;
    await press('button[title^="Closing"]');

    // Assert
    expect(check).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(early).toBe(0);
    expect(quit).toHaveBeenCalledOnce();
});

it('records shortcuts without triggering global shortcuts or accepting duplicates', async () => {
    // Arrange
    const { api } = await settings();
    const pause = vi.spyOn(api, 'pauseHotkeys');
    const target = element('.hotkey');
    const send = async (code: string, keyValue: string) => {
        await act(async () => {
            target.dispatchEvent(
                new KeyboardEvent('keydown', {
                    code,
                    key: keyValue,
                    ctrlKey: true,
                    altKey: true,
                    bubbles: true,
                }),
            );
        });
    };

    // Act
    await act(async () => target.focus());
    await key(target, 'Tab');
    await key(target, 'x');
    const invalid = document.body.textContent;
    await send('AltLeft', 'Alt');
    await send('KeyW', 'w');
    const duplicate = document.body.textContent;
    await send('KeyQ', 'q');
    await click('Save');
    const saved = await api.getSnapshot();

    // Assert
    expect(invalid).toContain(t.hotkeyInvalid);
    expect(duplicate).toContain(t.hotkeyDuplicate);
    expect(pause.mock.calls).toEqual([[true], [false]]);
    expect(saved.settings.hotkeys.join).toContain('Q');
});

it('uses the standard numeric fields for all three smart reminder settings', async () => {
    // Arrange
    await settings();

    // Act
    const hidden = element('.reminder-settings').textContent;
    await press('[role=switch][aria-label="Smart reminders"]');
    const shown = element('.reminder-settings').textContent;
    const fields = document.querySelectorAll<HTMLInputElement>(
        '.extra-panel .extra-fields input.field[type=number]',
    );

    // Assert
    expect(hidden).not.toContain('Important takes precedence');
    expect(shown).toContain('Important takes precedence');
    expect(Array.from(fields, (field) => field.getAttribute('aria-label'))).toEqual([
        'Normal',
        'Important',
        'Recurring',
    ]);
});

it('applies the notification profile and loads notification history', async () => {
    // Arrange
    const { api } = await settings();
    const save = vi.spyOn(api, 'saveExtraPreferences');

    // Act
    await choose('#notification-profile', 'presentation');
    await press('[role=switch][aria-label="Smart reminders"]');
    await click(t.save);
    await click('Notification history');
    await tick();

    // Assert
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][1].profile).toBe('presentation');
    expect(element('.extra-history').textContent.length).toBeGreaterThan(0);
});

it('keeps a single notification panel when no account is selected', async () => {
    // Arrange
    const { snap } = await demo('lang=en');
    delete snap.selectedAccountId;
    await render(h(Settings, { snap }));

    // Act
    await choose('#notification-profile', 'vacation');
    await choose('[aria-labelledby="appearance-title"] select', 'dark');

    // Assert
    expect(document.querySelectorAll('#notification-profile')).toHaveLength(1);
    expect(element<HTMLSelectElement>('#notification-profile').value).toBe('vacation');
});
