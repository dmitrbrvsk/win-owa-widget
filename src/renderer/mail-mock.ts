import {
    type MailApi,
    type MailEdit,
    mailId,
    mailOffset,
    parseMailDraft,
    replyDelivery,
} from '../shared/mail';
import { DemoMailbox } from '../shared/mail-demo';
import { MailUndo } from '../shared/mail-undo';
import { type Snapshot } from '../shared/types';

/** Explicit browser demo only. Never provides a fallback for a broken Electron bridge. */
export function mailMock(snapshot: () => Snapshot): MailApi {
    const mailboxes = new Map<string, DemoMailbox>();
    const undos = new WeakMap<DemoMailbox, MailUndo>();
    const undoOf = (box: DemoMailbox) => {
        const undo = undos.get(box) ?? new MailUndo();
        undos.set(box, undo);
        return undo;
    };
    const check = (account?: string) => {
        const s = snapshot();
        if (
            !s.settings.mailEnabled ||
            s.settings.privacyMode ||
            (account && account !== s.participantGroups.account)
        )
            throw new Error('Mail is disabled or account changed');
        const owner = s.participantGroups.account;
        const mailbox = mailboxes.get(owner) ?? new DemoMailbox();
        mailboxes.set(owner, mailbox);
        return mailbox;
    };
    return {
        openMail: async () => {
            check();
            location.hash = '#/mail';
        },
        mailChange: async (account, ids, action, folder) => {
            const box = check(account);
            const edit: MailEdit =
                action === 'move' ? { action, folder: mailId(folder) } : { action };
            const targets = ids.map((id) => ({ parent: box.message(id).parentFolderId }));
            const moved = ids.map((id) => box.change(id, edit));
            const undo = action === 'move' ? undoOf(box).remember(targets, moved) : undefined;
            return { status: 'changed', ...(undo && { undo }) };
        },
        mailUndo: async (account, token) => {
            const box = check(account);
            for (const { ref, from } of undoOf(box).take(token))
                box.change(ref.id, { action: 'move', folder: from });
            return { status: 'changed' };
        },
        mailSeen: async (account, ids) => {
            const box = check(account);
            for (const id of ids) box.change(id, { action: 'read' });
        },
        mailFolders: async (account) => check(account).folders(),
        mailList: async (account, folder, query) => check(account).list(folder, query),
        mailThread: async (account, id) => check(account).thread(id),
        mailFiles: async (account, message, action, file) => {
            const box = check(account);
            const files = box.message(message).attachments ?? [];
            if (action === 'all') return { saved: files.length };
            const item = files.find((f) => f.id === file);
            if (!item) throw new Error('Demo file unavailable');
            return action === 'preview' ? { text: box.attachment(item.id) } : { saved: 1 };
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
