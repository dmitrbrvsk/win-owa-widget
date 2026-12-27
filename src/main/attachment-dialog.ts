import { type BrowserWindow, dialog } from 'electron';

import { withWindowDialog } from './app-windows';

export function chooseAttachmentPath(parent: BrowserWindow, name?: string) {
    return withWindowDialog(parent, async () => {
        if (name) {
            const result = await dialog.showSaveDialog(parent, {
                defaultPath: name,
            });
            return result.canceled ? undefined : result.filePath;
        }
        const result = await dialog.showOpenDialog(parent, {
            properties: ['openDirectory', 'createDirectory'],
        });
        return result.canceled ? undefined : result.filePaths[0];
    });
}
