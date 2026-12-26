// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Settings } from '../src/renderer/Settings';

import { demo, element, press } from './demoScreen';
import { key, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each(['en', 'ru'])(
    'finds settings in both languages and keeps unsaved input in %s',
    async (lang) => {
        const { snap } = await demo(`lang=${lang}`);
        await render(h(Settings, { snap }));
        const address = element<HTMLInputElement>('input[placeholder="mail.company.ru"]');
        await typeText(address, 'private.example.org');
        await key(window, 'f', true);
        const input = element<HTMLInputElement>('input[type=search]');
        expect(document.activeElement).toBe(input);
        await typeText(input, 'private.example.org');
        expect(element('.settings-matches [role=status]')).toBeTruthy();
        await typeText(input, 'оБратный   отсчёт');
        await key(input, 'Enter');
        expect(document.activeElement?.textContent).toContain(
            lang === 'ru' ? 'Значок в трее' : 'Tray icon',
        );
        expect(input.value).toBe('');
        expect(address.value).toBe('private.example.org');
        await typeText(input, 'notification sound');
        await key(input, 'Escape');
        expect(document.querySelector('.settings-matches')).toBeNull();
        await typeText(input, 'Reminder Sound');
        await press('.settings-matches button');
        expect(document.activeElement?.textContent).toContain(
            lang === 'ru' ? 'Звук напоминания' : 'Reminder sound',
        );
        await typeText(input, 'mcp');
        expect(element('.settings-matches button').textContent).toContain('Local MCP');
    },
);

it.each(['en', 'ru'])('jumps to option labels and closed invitation checks in %s', async (lang) => {
    const { snap } = await demo(`lang=${lang}`);
    await render(h(Settings, { snap }));
    const input = element<HTMLInputElement>('input[type=search]');
    const ru = lang === 'ru';
    const checks = element<HTMLDetailsElement>('details.productivity-card');
    const domains = element<HTMLInputElement>('details.productivity-card input.field');
    await typeText(domains, 'internal.private.test');
    await typeText(input, 'internal.private.test');
    expect(element('.settings-matches [role=status]')).toBeTruthy();
    expect(checks.open).toBe(false);
    const jumpTo = async (text: string, title: string) => {
        await typeText(input, text);
        await key(input, 'Enter');
        expect((document.activeElement as HTMLElement)?.dataset.setting, text).toBe(title);
    };
    await jumpTo('Умные напоминания', ru ? 'Умные напоминания' : 'Smart reminders');
    await jumpTo(
        'Always-on-top mini widget',
        ru ? 'Мини-виджет поверх окон' : 'Always-on-top mini widget',
    );
    await jumpTo(ru ? 'Отпуск' : 'Vacation', ru ? 'Профиль уведомлений' : 'Notification profile');
    await jumpTo('Сбросить кеш', ru ? 'Сбросить кэш' : 'Reset cache');
    await jumpTo('Колокольчик', ru ? 'Звук напоминания' : 'Reminder sound');
    await jumpTo('Top left', ru ? 'Положение окна напоминания' : 'Reminder window position');
    const nested = ru ? 'Внешние адреса' : 'External recipients';
    await jumpTo(nested, nested);
    expect(checks.open).toBe(true);
    expect(domains.value).toBe('internal.private.test');
});

it.each([
    ['ru', 'Удалить аккаунт'],
    ['ru', 'Проверить подключение'],
    ['ru', 'Уведомлять о новых версиях'],
    ['ru', 'Удалить сохранённый пароль'],
    ['en', 'Copy support report'],
    ['en', 'Calendar color'],
    ['en', 'Set as primary'],
    ['ru', 'Название аккаунта'],
    ['en', 'Check for updates'],
    ['ru', 'Добавить аккаунт'],
])('finds a visible localized setting in %s by its exact label %s', async (lang, label) => {
    const { snap } = await demo(`lang=${lang}`);
    snap.accounts = ['a', 'b'].map((id) => ({
        id,
        label: id,
        color: '#188038',
        visible: true,
        phase: 'ok',
    }));
    snap.primaryAccountId = 'b';
    snap.selectedAccountId = 'a';
    snap.settings.account.username = 'demo@example.test';
    snap.settings.account.hasPassword = true;
    await render(h(Settings, { snap }));
    expect(document.body.textContent).toContain(label);
    const field = element<HTMLInputElement>('input[type=search]');

    const activated = vi.fn();
    const target = Array.from(document.querySelectorAll<HTMLElement>('[data-setting]')).find(
        (el) => el.dataset.setting === label,
    );
    target?.addEventListener('click', activated);
    await typeText(field, label);

    expect(document.querySelector('.settings-matches button')?.textContent ?? '').toContain(label);
    await key(field, 'Enter');
    expect(document.activeElement).toBe(target);
    expect(activated).not.toHaveBeenCalled();
});

it('stops held Enter on a found certificate action but allows a deliberate second press', async () => {
    const { snap } = await demo('lang=en');
    snap.settings.account.trustedCertHost = 'demo.example.test';
    snap.settings.account.trustedCertFingerprint = 'test-fingerprint';
    await render(h(Settings, { snap }));
    const field = element<HTMLInputElement>('input[type=search]');
    const forget = element<HTMLButtonElement>('button[data-setting="Forget"]');

    await typeText(field, 'Forget');
    await key(field, 'Enter');
    expect(document.activeElement).toBe(forget);

    // jsdom does not synthesize the native click. Check whether Chromium may perform it.
    const allowed = (repeat: boolean) =>
        forget.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true }),
        );
    expect(allowed(true)).toBe(false);
    expect(allowed(true)).toBe(false);
    expect(allowed(false)).toBe(true);
});
