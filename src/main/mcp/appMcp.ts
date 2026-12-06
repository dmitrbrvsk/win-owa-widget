import { app } from 'electron';
import nodePath from 'node:path';

import { participantGroupAccount } from '../../shared/participantGroups';
import { type CalendarService } from '../calendarService';

import { mcpConsent } from './consent';
import { McpController } from './controller';

export async function createAppMcp(
    service: CalendarService,
    confirm: (options: Electron.MessageBoxOptions) => Promise<boolean>,
    english: () => boolean,
): Promise<McpController> {
    const standalone = app.isPackaged && process.platform === 'win32';
    const directory = nodePath.join(app.getPath('userData'), 'mcp');
    const resources = app.isPackaged
        ? process.resourcesPath
        : nodePath.join(app.getAppPath(), 'dist');
    const controller = new McpController({
        directory,
        standalone,
        cliPath: standalone
            ? nodePath.join(directory, 'adapter', 'owa-widget-mcp.exe')
            : nodePath.join(resources, 'mcp', 'index.cjs'),
        view: () => ({
            account: participantGroupAccount(service.settings.account),
            revision: service.accountRevision,
            events: service.events,
            privacyMode: service.settings.privacyMode,
            sync: service.sync,
            version: app.getVersion(),
            demo: service.demo,
        }),
        confirm: (access) => confirm(mcpConsent(access, english())),
    });
    service.on('accountChanged', () => controller.revoke());
    app.once('will-quit', () => controller.close());
    await controller.initialize();
    return controller;
}
