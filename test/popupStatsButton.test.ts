import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { loadSettings, saveSettings } from '../src/main/store';
import { type AppSettings } from '../src/shared/types';
import { sanitizeUpdate } from '../src/shared/validate';

const profile = vi.hoisted(() => ({ directory: '' }));

vi.mock('electron', () => ({
    app: { isPackaged: true, getPath: () => profile.directory },
    safeStorage: { isEncryptionAvailable: () => false },
}));
vi.mock('../src/main/log', () => ({ log: { warn: vi.fn() } }));

const renderer = `
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Popup } from './src/renderer/Popup';
import { Settings } from './src/renderer/Settings';

const snap = {
    settings,
    events: [],
    sync: { phase: 'ok' },
    demo: false,
    version: 'test',
    taskbarLight: false,
    logPath: '',
    noteIds: [],
    participantGroups: { account: 'calendar-owner', groups: [] },
};
console.log(JSON.stringify({
    popup: renderToStaticMarkup(createElement(Popup, { snap })),
    preferences: renderToStaticMarkup(createElement(Settings, { snap })),
}));
`;

const root = fileURLToPath(new URL('..', import.meta.url));
let rendererBundle: string;

beforeAll(async () => {
    const bundled = await build({
        stdin: { contents: renderer, resolveDir: root, loader: 'ts' },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'esm',
        packages: 'external',
        plugins: [
            {
                name: 'isolated-preload',
                setup(builder) {
                    builder.onLoad({ filter: /src[\\/]renderer[\\/]api\.ts$/ }, () => ({
                        contents: 'export const api = {}; export const isBrowserDemo = false;',
                        loader: 'ts',
                    }));
                },
            },
        ],
    });
    rendererBundle = bundled.outputFiles[0].text;
});
beforeEach(() => {
    profile.directory = mkdtempSync(nodePath.join(tmpdir(), 'owa-stats-button-'));
});
afterEach(() => rmSync(profile.directory, { recursive: true, force: true }));

function renderWidget(settings: AppSettings): { popup: string; preferences: string } {
    const output = execFileSync(process.execPath, ['--input-type=module'], {
        cwd: root,
        input: `const settings = ${JSON.stringify(settings)};\n${rendererBundle}`,
        encoding: 'utf8',
    });
    return JSON.parse(output) as { popup: string; preferences: string };
}

function saveStatsButton(showStatsButton: boolean) {
    const current = loadSettings();
    saveSettings(sanitizeUpdate({ settings: { ...current, showStatsButton } }, current).settings);
}

it('hides the statistics button for new and pre-existing profiles', () => {
    const newProfile = loadSettings();
    expect(newProfile.showStatsButton).toBe(false);
    expect(renderWidget({ ...newProfile, language: 'en' }).popup).not.toContain(
        'aria-label="Meeting statistics"',
    );

    const legacyFile = nodePath.join(profile.directory, 'settings.json');
    writeFileSync(legacyFile, JSON.stringify({ theme: 'dark', language: 'en' }));
    const legacy = loadSettings();
    expect(legacy.theme).toBe('dark');
    expect(legacy).toMatchObject({
        showSearchButton: true,
        showCreateMeetingButton: true,
        showFindTimeButton: true,
        showRefreshButton: true,
        showStatsButton: false,
    });
    expect(renderWidget(legacy).popup).not.toContain('aria-label="Meeting statistics"');
});

it('persists the enabled and disabled states and renders the corresponding toolbar', () => {
    saveStatsButton(true);
    const enabled = { ...loadSettings(), language: 'en' as const };
    const enabledView = renderWidget(enabled);
    expect(enabled.showStatsButton).toBe(true);
    expect(enabledView.popup).toContain('aria-label="Meeting statistics"');
    expect(enabledView.preferences).toContain(
        'role="switch" aria-checked="true" aria-label="Show the Meeting statistics button"',
    );
    expect(
        sanitizeUpdate({ settings: { showStatsButton: 'false' } }, enabled).settings
            .showStatsButton,
    ).toBe(true);

    saveStatsButton(false);
    const disabled = { ...loadSettings(), language: 'ru' as const };
    const disabledView = renderWidget(disabled);
    expect(disabled.showStatsButton).toBe(false);
    expect(disabledView.popup).not.toContain('aria-label="Статистика встреч"');
    expect(disabledView.preferences).toContain(
        'role="switch" aria-checked="false" aria-label="Показывать кнопку «Статистика встреч»"',
    );
});

const toolbarButtons = [
    ['showSearchButton', 'Search'],
    ['showCreateMeetingButton', 'Create meeting'],
    ['showFindTimeButton', 'Find free time'],
    ['showRefreshButton', 'Refresh'],
] as const;

it.each(toolbarButtons)('applies %s without hiding the other buttons', (key, label) => {
    const initial = { ...loadSettings(), language: 'en' as const };
    const initialView = renderWidget(initial);
    expect(initialView.popup).toContain(`aria-label="${label}"`);
    expect(initialView.preferences).toContain(
        `role="switch" aria-checked="true" aria-label="Show the ${label} button"`,
    );

    const disabled = sanitizeUpdate({ settings: { ...initial, [key]: false } }, initial).settings;
    saveSettings(disabled);
    const stored = loadSettings();
    expect(stored[key]).toBe(false);
    const view = renderWidget(stored);
    expect(view.popup).not.toContain(`aria-label="${label}"`);
    expect(view.preferences).toContain(
        `role="switch" aria-checked="false" aria-label="Show the ${label} button"`,
    );
    for (const [otherKey, otherLabel] of toolbarButtons) {
        if (otherKey !== key) expect(view.popup).toContain(`aria-label="${otherLabel}"`);
    }
    expect(view.popup).toContain('aria-label="Settings"');
    expect(view.popup).toContain('aria-label="Close"');

    saveSettings(sanitizeUpdate({ settings: { ...stored, [key]: true } }, stored).settings);
    expect(renderWidget(loadSettings()).popup).toContain(`aria-label="${label}"`);
});
