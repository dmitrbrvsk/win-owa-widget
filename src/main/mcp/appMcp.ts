import { boxFor } from '../outboxIpc';
import { runtime } from '../appRuntime';
import { extrasOwner, calendarRevision } from '../calendarContext';
import { watchCommand } from '../scheduling';
import { openAvailability, openCreateMeeting } from '../widgetWindows';
import { McpToolError } from '../../shared/mcpErrors';
import { app } from 'electron';
import nodePath from 'node:path';

import { participantGroupAccount } from '../../shared/participantGroups';
import { oneLine } from '../../shared/text';
import { type CalendarAccounts } from '../calendarAccounts';
import { type CalendarService } from '../calendarService';
import { type MeetingGate } from '../meetingGate';

import { createCalendarToolbox } from './calendarToolsFactory';
import { compositeToolbox } from './compositeToolbox';
import { mcpConsent } from './consent';
import { McpController } from './controller';
import { createMailToolbox } from './mailToolsFactory';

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
        tools: () => {
            const calendarTools = createCalendarToolbox({
                service,
                accounts,
                confirm,
                english,
                gate,
                watch: async (input, id, calendar, valid) => {
                    const revision = calendarRevision();
                    const allowed = () =>
                        service.settings.notifyChanges &&
                        runtime.extras.preferences(extrasOwner(calendar)).profile === 'work';
                    if (!allowed())
                        throw new McpToolError(
                            'setting_disabled',
                            'Enable change notifications and the work profile.',
                        );
                    await watchCommand(
                        {
                            id,
                            valid: () =>
                                valid() && !runtime.quitting && revision === calendarRevision(),
                            ru: !english(),
                            allowed,
                            load: (req) => calendar.availability(req),
                            draft: (data) => openCreateMeeting(data, id),
                            show: openAvailability,
                        },
                        { kind: 'start', input },
                    );
                },
            });
            return compositeToolbox(
                calendarTools,
                createMailToolbox({
                    invite: (args, ctx) => calendarTools.handle('create_meeting', args, ctx),
                    service,
                    accounts,
                    confirm,
                    english,
                    outbox: (id) => {
                        if (!id && !service.demo)
                            throw new McpToolError('not_found', 'Select a calendar account.');
                        return boxFor(id ?? 'demo');
                    },
                }),
            );
        },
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
