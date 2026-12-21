// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Settings } from '../src/renderer/Settings';
import { dict } from '../src/shared/i18n';

import { demo, element, press, tick } from './demoScreen';
import { click, key, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
async function configured(lang: 'en' | 'ru') {
    const { api, snap } = await demo(`lang=${lang}`);
    snap.accounts = [{ id: 'one', label: 'Work', visible: true, color: '#123456', phase: 'ok' }];
    snap.selectedAccountId = 'one';
    snap.settings.account = {
        ...snap.settings.account,
        username: 'user',
        hasPassword: true,
        useWindowsAuth: false,
        trustedCertHost: 'mail.example.org',
        trustedCertFingerprint: 'fixture',
    };
    await render(h(Settings, { snap }));
    return { api, snap, labels: dict(lang) };
}
it.each(['en', 'ru'] as const)(
    'clears a stored password and suppresses testing while changing the account in %s',
    async (lang) => {
        // Arrange
        const { api, labels } = await configured(lang);
        const save = vi.spyOn(api, 'saveSettings').mockResolvedValue({ passwordRemoved: true });

        // Act
        await click(labels.passwordClear);
        await click(labels.save);
        await tick(2100);
        const removed = document.body.textContent;
        await typeText(element<HTMLInputElement>('input[type=password]'), 'draft');
        await typeText(element<HTMLInputElement>('input[autocomplete=username]'), '');
        const hidden = document.querySelector('input[type=password]');
        await typeText(element<HTMLInputElement>('input[autocomplete=username]'), 'updated');
        await typeText(
            element<HTMLInputElement>(`input[aria-label="${labels.serverUrl}"]`),
            'mail.new.example.org',
        );
        await click(labels.save);

        // Assert
        expect(save.mock.calls[0][0].password).toBe('');
        expect(removed).toContain(lang === 'en' ? 'Enter the password' : 'Введите пароль');
        expect(hidden).toBeNull();
        expect(save.mock.calls[1][0].password).toBeUndefined();
        expect(save.mock.calls[1][0].settings.account.username).toBe('updated');
        expect(document.body.textContent).toContain(
            lang === 'en' ? 'before testing' : 'перед проверкой',
        );
    },
);

it('reports a failed pin reset against the selected account', async () => {
    // Arrange
    const { api, labels } = await configured('en');
    const forget = vi.spyOn(api, 'forgetCertificate').mockRejectedValue(new Error('stale pin'));

    // Act
    await click(labels.forgetCert);

    // Assert
    expect(forget).toHaveBeenCalledWith('one');
    expect(document.body.textContent).toContain('stale pin');
});

it('supports reassigning disabled shortcuts and clearing saved suggestions', async () => {
    // Arrange
    const { api } = await configured('en');
    const target = element('.hotkey');
    const forget = vi.spyOn(api, 'forgetFrequent');

    // Act
    await act(async () => target.focus());
    await key(target, 'Escape');
    await act(async () => target.focus());
    await key(target, 'Delete');
    const disabled = target.textContent;
    await press('.setting-row .label .link-btn');
    await press('.hotkey-row .icon-btn');
    await click('Forget frequent people');
    await click('Show the introduction again');
    await tick();

    // Assert
    expect(disabled).toContain(t.hotkeyOff);
    expect(forget).toHaveBeenCalledOnce();
    expect(location.hash).toContain('welcome');
});
