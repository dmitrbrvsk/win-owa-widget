import {
    inboxSoap,
    MAIL_FIND_ACTION,
    MAIL_GET_ACTION,
    messageSoap,
    parseInbox,
    parseMessage,
} from './ews-mail';
import { type OwaTransport } from './owa-transport';

export function createInboxReader(transport: Pick<OwaTransport, 'ews'>) {
    return {
        async mailInbox(offset: number) {
            const response = await transport.ews(
                inboxSoap(offset),
                MAIL_FIND_ACTION,
                'MailInbox',
                30_000,
            );
            return parseInbox(response.text(), offset);
        },
        async mailMessage(id: string) {
            const response = await transport.ews(
                messageSoap(id),
                MAIL_GET_ACTION,
                'MailMessage',
                30_000,
            );
            return parseMessage(response.text(), id);
        },
    };
}
