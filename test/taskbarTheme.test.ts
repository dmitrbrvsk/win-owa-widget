import { afterEach, expect, it, vi } from 'vitest';

import { runtime } from '../src/main/app-runtime';
import { broadcast } from '../src/main/broadcast';
import { readTaskbarTheme } from '../src/main/taskbar-theme';
import { refreshTray } from '../src/main/tray-icon';

const query = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFile: query }));
vi.mock('../src/main/app-runtime', () => ({ runtime: { taskbarLight: false } }));
vi.mock('../src/main/broadcast', () => ({ broadcast: vi.fn() }));
vi.mock('../src/main/tray-icon', () => ({ refreshTray: vi.fn() }));
afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    runtime.taskbarLight = false;
});

it.each(['D:/Windows', undefined])(
    'uses the system registry tool and refreshes the tray only on theme changes (%s)',
    (root) => {
        // Arrange
        vi.stubGlobal('process', { ...process, platform: 'win32', env: { SystemRoot: root } });
        const run = (err: Error | null, output: string) => {
            readTaskbarTheme();
            const done = query.mock.lastCall![3] as (e: Error | null, text: string) => void;
            done(err, output);
            return runtime.taskbarLight;
        };
        const light = 'SystemUsesLightTheme    REG_DWORD    0x1';

        // Act
        const values = [
            run(null, light),
            run(null, light),
            run(null, 'SystemUsesLightTheme REG_DWORD 0x0'),
            run(new Error('Unavailable'), light),
        ];

        // Assert
        expect(values).toEqual([true, true, false, false]);
        expect(query).toHaveBeenCalledWith(
            expect.stringMatching(/^[CD]:[\\/]Windows[\\/]System32[\\/]reg\.exe$/),
            expect.arrayContaining(['query', 'SystemUsesLightTheme']),
            expect.objectContaining({ windowsHide: true, timeout: 3000 }),
            expect.any(Function),
        );
        expect(broadcast).toHaveBeenCalledTimes(2);
        expect(refreshTray).toHaveBeenCalledTimes(2);
    },
);
