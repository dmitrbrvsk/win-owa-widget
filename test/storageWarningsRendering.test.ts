import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, expect, it } from 'vitest';

// Run the real renderer with its JSX configuration and a stub for the Electron preload.
const fixture = `
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_SETTINGS } from './src/main/store.defaults';
import { Calendar } from './src/renderer/calendar';
import { ExtraSettings } from './src/renderer/extra-settings';
import { DEFAULT_PREFERENCES } from './src/shared/meeting-extras';
import { Popup } from './src/renderer/popup';

const snapshot = {
    events: [],
    sync: { phase: 'ok' },
    settings: { ...DEFAULT_SETTINGS, language: 'en' },
    participantGroups: { account: 'calendar-owner', groups: [] },
    noteIds: [],
    demo: false,
    version: 'test',
    logPath: '',
    taskbarLight: false,
};
const render = (component, overrides = {}, props = {}) =>
    renderToStaticMarkup(createElement(component, { ...props, snap: { ...snapshot, ...overrides } }));
const storage = (extrasStorage, language = 'en') =>
    render(
        ExtraSettings,
        { extrasStorage, settings: { ...snapshot.settings, language } },
        { extras: { prefs: DEFAULT_PREFERENCES } },
    );
const withCacheFailure = (component, language = 'en') => render(component, {
    sync: { ...snapshot.sync, cacheWriteFailed: true },
    settings: { ...snapshot.settings, language },
});

console.log(JSON.stringify({
    storage: {
        healthy: storage({ nearLimit: false }),
        nearLimit: storage({ nearLimit: true }),
        nearLimitRussian: storage({ nearLimit: true }, 'ru'),
        restored: storage({ recovery: 'restored' }),
        unavailable: storage({ recovery: 'unavailable' }),
    },
    cache: {
        calendar: withCacheFailure(Calendar),
        calendarRussian: withCacheFailure(Calendar, 'ru'),
        healthyCalendar: render(Calendar),
        popup: withCacheFailure(Popup),
        healthyPopup: render(Popup),
    },
}));
`;

interface Rendered {
    storage: {
        healthy: string;
        nearLimit: string;
        nearLimitRussian: string;
        restored: string;
        unavailable: string;
    };
    cache: {
        calendar: string;
        calendarRussian: string;
        healthyCalendar: string;
        popup: string;
        healthyPopup: string;
    };
}

let rendered: Rendered;

beforeAll(async () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const bundled = await build({
        stdin: { contents: fixture, resolveDir: root, loader: 'ts' },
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
    const output = execFileSync(process.execPath, ['--input-type=module'], {
        cwd: root,
        input: bundled.outputFiles[0].text,
        encoding: 'utf8',
    });
    rendered = JSON.parse(output) as Rendered;
});

it('uses the shared settings field and an associated label for the notification profile', () => {
    expect(rendered.storage.healthy).toContain(
        '<label class="label" for="notification-profile">Notification profile</label><select class="field" id="notification-profile">',
    );
    expect(rendered.storage.nearLimitRussian).toContain(
        '<label class="label" for="notification-profile">Профиль уведомлений</label>',
    );
});

it('renders the storage capacity warning in the selected language', () => {
    expect(rendered.storage.healthy).not.toContain('role="status"');
    expect(rendered.storage.nearLimit).toContain(
        'role="status">Meeting data storage is almost full.</p>',
    );
    expect(rendered.storage.nearLimitRussian).toContain(
        'role="status">Хранилище данных встреч почти заполнено.</p>',
    );
});

it('renders a distinct status for a restored backup and unavailable meeting data', () => {
    expect(rendered.storage.restored).toContain(
        'role="status">Meeting data was loaded from a backup.</p>',
    );
    expect(rendered.storage.unavailable).toContain(
        'role="status">Meeting data and its backup could not be opened.</p>',
    );
});

it('renders a localized cache warning in the calendar only when saving fails', () => {
    const warning = 'Could not save the calendar for offline use';
    expect(rendered.cache.calendar).toContain(`role="status">${warning}</span>`);
    expect(rendered.cache.calendarRussian).toContain(
        'role="status">Не удалось сохранить календарь для работы без сети</span>',
    );
    expect(rendered.cache.healthyCalendar).not.toContain(warning);
});

it('shows the accessible cache indicator alongside successful sync in the popup', () => {
    const warning = 'Could not save the calendar for offline use';
    expect(rendered.cache.popup).toContain(`title="${warning}" role="img" aria-label="${warning}"`);
    expect(rendered.cache.popup).toContain('Synced just now');
    expect(rendered.cache.healthyPopup).not.toContain(warning);
});
