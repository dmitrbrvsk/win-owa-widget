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
import { type OwaTransport } from './owaTransport';

export function createEwsMailTransport(transport: Pick<OwaTransport, 'ews'>): MailBackend {
    return {
        async mailInbox(offset) {
            const response = await transport.ews(
                inboxSoap(offset),
                MAIL_FIND_ACTION,
                'MailInbox',
                30_000,
            );
            return parseInbox(response.text(), offset);
        },
        async mailMessage(id) {
            const response = await transport.ews(
                messageSoap(id),
                MAIL_GET_ACTION,
                'MailMessage',
                30_000,
            );
            return parseMessage(response.text(), id);
        },
        async sendMail(input: MailDelivery, beforeSend?: () => void) {
            const soap = sendMailSoap(input);
            try {
                const response = await transport.ews(soap, MAIL_SEND_ACTION, 'SendMail', 45_000, {
                    check: beforeSend,
                });
                verifyMailSent(response.text());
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
