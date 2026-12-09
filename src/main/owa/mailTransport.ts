import { type MailDelivery } from '../../shared/mail';
import { type MailBackend } from '../mailSession';

import { OwaError } from './errors';
import {
    inboxSoap,
    MAIL_FIND_ACTION,
    MAIL_GET_ACTION,
    MAIL_SEND_ACTION,
    MailRejectedError,
    messageSoap,
    parseInbox,
    parseMessage,
    sendMailSoap,
    verifyMailSent,
} from './ewsMail';
import { MailDeliveryUncertainError } from './mailDeliveryError';

interface Request {
    soap: string;
    action: string;
    what: string;
    timeoutMs: number;
    changes?: boolean;
    beforeSend?: () => void;
}
export function mailTransport(ews: (request: Request) => Promise<{ text(): string }>): MailBackend {
    return {
        mailInbox: async (offset) =>
            parseInbox(
                (
                    await ews({
                        soap: inboxSoap(offset),
                        action: MAIL_FIND_ACTION,
                        what: 'MailInbox',
                        timeoutMs: 30_000,
                    })
                ).text(),
                offset,
            ),
        mailMessage: async (id) =>
            parseMessage(
                (
                    await ews({
                        soap: messageSoap(id),
                        action: MAIL_GET_ACTION,
                        what: 'MailMessage',
                        timeoutMs: 30_000,
                    })
                ).text(),
                id,
            ),
        async sendMail(input: MailDelivery, beforeSend?: () => void) {
            const soap = sendMailSoap(input);
            try {
                verifyMailSent(
                    (
                        await ews({
                            soap,
                            action: MAIL_SEND_ACTION,
                            what: 'SendMail',
                            timeoutMs: 45_000,
                            changes: true,
                            beforeSend,
                        })
                    ).text(),
                );
            } catch (error) {
                if (
                    error instanceof MailRejectedError ||
                    (error instanceof OwaError && error.kind === 'auth')
                )
                    throw error;
                throw new MailDeliveryUncertainError(
                    'Письмо могло быть отправлено. Проверьте «Отправленные» в OWA / Check Sent Items in OWA before retrying',
                );
            }
        },
    };
}
