import { expect, it, vi } from 'vitest';

import { uiLang } from '../src/main/app-actions';
import { runtime } from '../src/main/app-runtime';
import { alreadyRunningText, trayWelcomeText } from '../src/main/startup-text';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';

const system = vi.hoisted(() => ({ locale: 'en-US' }));
vi.mock('electron', () => ({ app: { getLocale: () => system.locale }, shell: {} }));
vi.mock('../src/main/log', () => ({ log: { info: vi.fn(), warn: vi.fn() } }));

it('ships without a preset Exchange server', () => {
    expect(DEFAULT_SETTINGS.account.serverUrl).toBe('');
});

it('uses the system language until the settings are loaded', () => {
    expect(runtime.service).toBeUndefined();
    expect(uiLang()).toBe('en');
    system.locale = 'ru-RU';
    expect(uiLang()).toBe('ru');
});

it('shows the startup messages in the selected language', () => {
    const texts = (lang: 'en' | 'ru') =>
        JSON.stringify([alreadyRunningText(lang), trayWelcomeText(lang)]);
    expect(texts('en')).not.toMatch(/[а-яё]/i);
    expect(texts('ru')).toMatch(/уже запущен.*работает/);
});
