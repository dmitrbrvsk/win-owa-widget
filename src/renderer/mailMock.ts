import { type MailApi, mailId, mailOffset, parseMailDraft, replyDelivery } from '../shared/mail';
import { DemoMailbox } from '../shared/mailDemo';
import { type Snapshot } from '../shared/types';

/** Explicit browser demo only. Never provides a fallback for a broken Electron bridge. */
export function mailMock(snapshot: () => Snapshot): MailApi {
    let mailbox: DemoMailbox | undefined;
    const check = (account?: string) => {
        const s = snapshot();
        if (
            !s.settings.mailEnabled ||
            s.settings.privacyMode ||
            (account && account !== s.participantGroups.account)
        )
            throw new Error('Mail is disabled or account changed');
        mailbox ??= new DemoMailbox();
        return mailbox;
    };
    return {
        openMail: async () => {
            check();
            location.hash = '#/mail';
        },
        mailInbox: async (account, offset) => check(account).inbox(mailOffset(offset)),
        mailMessage: async (account, id) => check(account).message(mailId(id)),
        mailSend: async (account, input) => {
            const mail = check(account);
            const draft = parseMailDraft(input);
            const delivery =
                draft.kind === 'reply'
                    ? replyDelivery(mail.message(draft.replyToId), draft.body)
                    : draft;

            // eslint-disable-next-line no-alert -- Explicit browser demo has no Electron native dialog.
            const allowed = window.confirm(
                `Демо / Demo\n\n${delivery.to.join(', ')}\n${delivery.subject}\n\n${delivery.body}\n\nНичего не отправляется / Nothing is sent`,
            );
            if (!allowed) return { status: 'cancelled' };
            return { status: 'sent' };
        },
    };
}
