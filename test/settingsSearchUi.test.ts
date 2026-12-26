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
