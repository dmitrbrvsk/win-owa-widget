// Wires the mail MCP tools to the account calendars and the native sending confirmation.
import { McpToolError } from '../../shared/mcpErrors';
import { type CalendarAccounts } from '../calendarAccounts';
import { type CalendarService } from '../calendarService';
import { type MailClient } from '../owa/mailClient';

import { accountIdentity } from './accountIdentity';
import { mailDialogs } from './mailConfirm';
import { type MailToolDeps } from './mailToolTypes';
import { type Toolbox } from './toolbox';
import { MailTools } from './toolsMail';

interface MailFactoryOptions {
    invite?: MailToolDeps['invite'];
    outbox?: MailToolDeps['outbox'];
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
    const run = <T>(
        accountId: string | undefined,
        call: (mail: MailClient) => Promise<T>,
        check?: () => void,
    ) => {
        const calendar = calendarFor(accountId);
        if (!calendar) throw new McpToolError('not_found', 'Account not available.');
        return calendar.withMail(call, check);
    };
    const deps: MailToolDeps = {
        async history(range, id) {
            const calendar = calendarFor(id);
            if (!calendar) throw new McpToolError('not_found', 'Account unavailable.');
            return calendar.statsEvents(range);
        },
        invite: options.invite,
        outbox: options.outbox,
        ownEmail: async (accountId) => calendarFor(accountId)?.ownAddress(),
        folders: (accountId) => run(accountId, (mail) => mail.folders()),
        conversations: (folder, cursor, unreadOnly, count, accountId) =>
            run(accountId, (mail) => mail.conversations(folder, cursor, unreadOnly, count)),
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
            const calendar = calendarFor(accountId);
            if (!calendar) throw new McpToolError('not_found', 'Account not available.');
            const revision = calendar.accountRevision;
            const identity = accountIdentity(calendar, accounts, accountId);
            for (const page of mailDialogs(change, options.english(), identity)) {
                check();
                // eslint-disable-next-line no-await-in-loop -- The final action requires review of all preceding pages.
                if (!(await confirm(page)))
                    throw new McpToolError('cancelled', 'The user cancelled the mail operation.');
                if (calendar !== calendarFor(accountId) || calendar.accountRevision !== revision)
                    throw new McpToolError('unavailable', 'Account changed during confirmation.');
            }
        },
        saveDraft: (outgoing, id, check) => run(id, (mail) => mail.saveDraft(outgoing), check),
        send: (outgoing, accountId, check) => run(accountId, (mail) => mail.send(outgoing), check),
    };
    return new MailTools(deps);
}
