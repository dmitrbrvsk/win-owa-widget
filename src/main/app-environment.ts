import { app } from 'electron';

import { describeError, log } from './log';
import { registerRendererScheme } from './renderer-protocol';

// Demo data and the screenshot hook are developer tools: an installed build ignores them.
export const DEMO =
    !app.isPackaged && (process.env.OWA_DEMO === '1' || process.argv.includes('--demo'));

registerRendererScheme();

app.setAppUserModelId('com.dmitrbrvsk.owawidget');

// A tray widget has nothing for a GPU to do: software rendering inside the browser process drops
// a whole Chromium process (and its memory) and sidesteps driver glitches on corporate laptops.
app.disableHardwareAcceleration();

app.commandLine.appendSwitch('in-process-gpu');

export const VERSION = app.getVersion();

process.on('uncaughtException', (e) =>
    log.error(`uncaught: ${describeError(e)}\n${e.stack ?? ''}`),
);

process.on('unhandledRejection', (e) => log.error(`unhandled rejection: ${describeError(e)}`));
