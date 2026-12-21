import { ipcMain } from 'electron';

import { isTrustedSender } from './security';

/** `ipcMain.handle` that answers only our own renderer page. */
export function handle<A extends unknown[]>(
    channel: string,
    fn: (e: Electron.IpcMainInvokeEvent, ...args: A) => unknown,
) {
    ipcMain.handle(channel, (e, ...args) => {
        if (!isTrustedSender(e)) throw new Error('Недопустимый отправитель');
        return fn(e, ...(args as A));
    });
}

export function listen(
    channel: string,
    fn: (e: Electron.IpcMainEvent, ...args: unknown[]) => void,
) {
    ipcMain.on(channel, (e, ...args) => {
        if (isTrustedSender(e)) fn(e, ...args);
    });
}
