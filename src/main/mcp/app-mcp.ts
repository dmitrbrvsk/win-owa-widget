import { app } from 'electron';
import nodePath from 'node:path';

import { participantGroupAccount } from '../../shared/participant-groups';
import { oneLine } from '../../shared/text';
import { type CalendarAccounts } from '../calendar-accounts';
import { type CalendarService } from '../calendar-service';
import { type MeetingGate } from '../meeting-gate';

import { createCalendarToolbox } from './calendar-tools-factory';
import { compositeToolbox } from './composite-toolbox';
import { mcpConsent } from './consent';
import { McpController } from './controller';
import { createMailToolbox } from './mail-tools-factory';

export async function createAppMcp(
    service: CalendarService,
    confirm: (options: Electron.MessageBoxOptions) => Promise<boolean>,
    english: () => boolean,
    gate: MeetingGate,
    accounts?: CalendarAccounts,
): Promise<McpController> {
    const standalone = app.isPackaged && process.platform === 'win32';
    const directory = nodePath.join(app.getPath('userData'), service.demo ? 'mcp-demo' : 'mcp');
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
            account: accounts
                ? 'saved-accounts'
                : participantGroupAccount(service.settings.account),
            revision: accounts ? 0 : service.accountRevision,
            primaryAccountId: accounts?.primaryId,
            events: accounts?.events ?? service.events,
            privacyMode: service.settings.privacyMode,
            sync: service.sync,
            version: app.getVersion(),
            demo: service.demo,
        }),
        sources:
            accounts &&
            (() =>
                accounts.summaries().map(({ id, label }) => {
                    const calendar = accounts.calendar(id);
                    const { account } = calendar.settings;
                    return {
                        id,
                        label: [
                            oneLine(label, 100),
                            `Exchange — ${account.serverUrl}`,
                            account.useWindowsAuth
                                ? 'Windows SSO'
                                : `${english() ? 'Login' : 'Логин'} — ${oneLine(account.username, 256)}`,
                        ].join('\n'),
                        owner: participantGroupAccount(account),
                        revision: calendar.accountRevision,
                        sync: calendar.sync,
                    };
                })),
        confirm: (access, label) => confirm(mcpConsent(access, english(), label)),
        tools: () =>
            compositeToolbox(
                createCalendarToolbox({ service, accounts, confirm, english, gate }),
                createMailToolbox({ service, accounts, confirm, english }),
            ),
    });
    if (accounts) {
        const revoke = (id: string, owner: string) => {
            void controller.removeSource(id, owner).catch(() => {});
        };
        accounts.on('removed', revoke);
        accounts.on('ownerChanged', revoke);
    } else {
        service.on('accountChanged', () => controller.revoke());
    }
    app.once('will-quit', () => controller.close());
    await controller.initialize();
    return controller;
}
