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
