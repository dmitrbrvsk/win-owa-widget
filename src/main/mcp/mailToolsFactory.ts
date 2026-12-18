// Wires the mail MCP tools to the account calendars and the native sending confirmation.
import { type CalendarAccounts } from '../calendarAccounts';
import { type CalendarService } from '../calendarService';
import { type MailClient } from '../owa/mailClient';
import { type OutgoingMail } from '../owa/mailSendSoap';

import { type MailToolDeps } from './mailToolTypes';
import { type Toolbox, type ToolContext } from './toolbox';
import { MailTools } from './toolsMail';
import { type ActiveCheck } from './toolTypes';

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
        if (accountId && accounts.has(accountId)) return accounts.calendar(accountId);
        const primary = accounts.primaryId;
        return primary ? accounts.calendar(primary) : undefined;
    };
    const run = <T>(accountId: string | undefined, call: (mail: MailClient) => Promise<T>) => {
        const calendar = calendarFor(accountId);
        if (!calendar) throw new Error('Аккаунт не настроен');
        return calendar.withMail(call);
    };
    const deps: MailToolDeps = {
        folders: (accountId) => run(accountId, (mail) => mail.folders()),
        conversations: (folder, cursor, unreadOnly, count, accountId) =>
            run(accountId, (mail) => mail.conversations(folder, cursor, unreadOnly, count)),
        thread: (id, maxItems, accountId) => run(accountId, (mail) => mail.thread(id, maxItems)),
        message: (ref, accountId) => run(accountId, (mail) => mail.message(ref)),
        updateItems: (targets, update, accountId) =>
            run(accountId, (mail) => mail.updateItems(targets, update)),
        moveItems: (refs, toFolder, accountId) =>
            run(accountId, (mail) => mail.moveItems(refs, toFolder)),
        search: (query, offset, count, accountId, sessionId) =>
            run(accountId, (mail) => mail.search(query, offset, count, sessionId)),
        attachment: (id, accountId) => run(accountId, (mail) => mail.attachment(id)),
        send: async (outgoing: OutgoingMail, accountId: string | undefined, check: ActiveCheck) => {
            const calendar = calendarFor(accountId);
            if (!calendar) throw new Error('Аккаунт не настроен');
            const approved = await confirm(sendDialog(outgoing, options.english()));
            if (!approved) return { sent: false, cancelled: true };
            check();
            const ref = await calendar.withMail((mail) => mail.send(outgoing));
            return { sent: !!ref };
        },
    };
    return new MailTools(deps);
}

/** Native confirmation of one outgoing message: what the user reads is what will be sent. */
export function sendDialog(outgoing: OutgoingMail, english: boolean): Electron.MessageBoxOptions {
    const to = outgoing.to.join(', ');
    const cc = outgoing.cc.length ? `\n${english ? 'Cc' : 'Копия'}: ${outgoing.cc.join(', ')}` : '';
    const body = outgoing.body.slice(0, 1500);
    return {
        type: 'question',
        title: 'OWA Widget',
        message: english ? 'Send this email?' : 'Отправить это письмо?',
        detail: `${english ? 'To' : 'Кому'}: ${to}${cc}\n${english ? 'Subject' : 'Тема'}: ${outgoing.subject}\n\n${body}`,
        buttons: english ? ['Cancel', 'Send'] : ['Отмена', 'Отправить'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
    };
}

export type { ToolContext };
