// Wires the mail MCP tools to the account calendars and the native sending confirmation.
import { McpToolError } from '../../shared/mcp-errors';
import { type CalendarAccounts } from '../calendar-accounts';
import { type CalendarService } from '../calendar-service';
import { confirmMail } from '../mail-confirm';
import { type MailOperations } from '../mail-service';

import { accountIdentity } from './account-identity';
import { type MailToolDeps } from './mail-tool-types';
import { type Toolbox } from './toolbox';
import { MailTools } from './tools-mail';

interface MailFactoryOptions {
    service: CalendarService;
    accounts?: CalendarAccounts;
    confirm: (options: Electron.MessageBoxOptions) => Promise<boolean>;
    english: () => boolean;
}

/** A mail toolbox bound to the account calendars and a native send dialog. */
export function createMailToolbox(options: MailFactoryOptions): Toolbox {
    const { service, accounts, confirm } = options;
    const calendarFor = (accountId?: string): CalendarService | undefined => {
        if (!accounts) return service;
        if (accountId) return accounts.has(accountId) ? accounts.calendar(accountId) : undefined;
        const primary = accounts.primaryId;
        return primary ? accounts.calendar(primary) : undefined;
    };
    const requireCalendar = (accountId?: string) => {
        const calendar = calendarFor(accountId);
        if (!calendar) throw new McpToolError('not_found', 'Account not available.');
        return calendar;
    };
    const run = <T>(
        accountId: string | undefined,
        call: (mail: MailOperations) => Promise<T>,
        check?: () => void,
    ) => requireCalendar(accountId).mail.run(call, check);
    const deps: MailToolDeps = {
        ownEmail: async (accountId) => calendarFor(accountId)?.ownAddress(),
        folders: (accountId) => run(accountId, (mail) => mail.folders()),
        conversations: (folder, cursor, unreadOnly, count, accountId) =>
            run(accountId, (mail) =>
                mail.conversations(folder, cursor, unreadOnly ? 'unread' : 'all', count),
            ),
        thread: (id, maxItems, accountId, includeDeleted) =>
            run(accountId, (mail) => mail.thread(id, maxItems, includeDeleted)),
        message: (ref, accountId) => run(accountId, (mail) => mail.message(ref)),
        updateItems: (targets, update, accountId, check) =>
            run(accountId, (mail) => mail.updateItems(targets, update), check),
        moveItems: (refs, toFolder, accountId, check) =>
            run(accountId, (mail) => mail.moveItems(refs, toFolder), check),
        search: (query, offset, count, accountId, sessionId) =>
            run(accountId, (mail) => mail.search(query, offset, count, sessionId)),
        endSearch: async (sessionId, accountId) =>
            run(accountId, (mail) => mail.endSearch(sessionId)),
        attachment: (id, accountId) => run(accountId, (mail) => mail.attachment(id)),
        approve: async (change, accountId, check) => {
            const calendar = requireCalendar(accountId);
            if (calendar.demo && !('action' in change))
                throw new McpToolError('unavailable', 'Sending email is unavailable in demo mode.');
            const revision = calendar.accountRevision;
            const identity = accountIdentity(calendar, accounts, accountId);
            const guard = () => {
                check();
                if (calendar !== calendarFor(accountId) || calendar.accountRevision !== revision)
                    throw new McpToolError('unavailable', 'Account changed during confirmation.');
            };
            if (!(await confirmMail(change, options.english(), identity, guard, confirm)))
                throw new McpToolError('cancelled', 'The user cancelled the mail operation.');
        },
        send: (outgoing, accountId, check) => requireCalendar(accountId).mail.send(outgoing, check),
    };
    return new MailTools(deps);
}
