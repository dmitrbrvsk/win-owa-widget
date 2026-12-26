import { execFile } from 'node:child_process';
import nodePath from 'node:path';

import { runtime } from './app-runtime';
import { broadcast } from './broadcast';
import { refreshTray } from './tray-icon';

/** Windows 10/11 keep the taskbar theme separately from the app theme. */
export function readTaskbarTheme() {
    if (process.platform !== 'win32') return;
    // Full path: a program named reg.exe earlier in PATH must not be able to stand in.
    const reg = nodePath.join(
        process.env.SystemRoot ?? String.raw`C:\Windows`,
        'System32',
        'reg.exe',
    );
    execFile(
        reg,
        [
            'query',
            String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize`,
            '/v',
            'SystemUsesLightTheme',
        ],
        { windowsHide: true, timeout: 3000 },
        (err, stdout) => {
            const light = !err && /SystemUsesLightTheme\s+REG_DWORD\s+0x1/i.test(stdout);
            if (light !== runtime.taskbarLight) {
                runtime.taskbarLight = light;
                broadcast();
                refreshTray();
            }
        },
    );
}
