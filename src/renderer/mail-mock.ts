import { type FindTimeRequest, findTimeRequest } from '../shared/find-time';
import {
    type MailApi,
    type MailDraft,
    type MailEdit,
    mailId,
    mailOffset,
    parseMailDraft,
    replyAllAddresses,
    replyDelivery,
} from '../shared/mail';
import { DEMO_ADDRESS, DemoMailbox } from '../shared/mail-demo';
import { type MailTarget } from '../shared/mail-target';
import { MailUndo } from '../shared/mail-undo';
import { type OwaApi, type Snapshot } from '../shared/types';

/** What the demo confirmation shows: recipients and subject of each kind of letter. */
function demoDelivery(mail: DemoMailbox, draft: MailDraft) {
    if (draft.kind === 'new') return draft;
    const source = mail.message(draft.replyToId);
    if (draft.kind === 'reply') return replyDelivery(source, draft.body);
    const forward = draft.kind === 'forward';
    return {
        to: forward ? draft.to : replyAllAddresses(source),
        cc: forward ? draft.cc : [],
        subject: `${forward ? 'Fw' : 'Re'}: ${source.subject}`,
        body: draft.body,
    };
}

/** The demo mailbox starts with this many unread letters. */
export const demoUnread = new DemoMailbox().unread().unread;

/** Explicit browser demo only. Never provides a fallback for a broken Electron bridge. */
export function mailMock(
    snapshot: () => Snapshot,
): MailApi & Pick<OwaApi, 'getFindTime' | 'onFindTime'> {
    const mailboxes = new Map<string, DemoMailbox>();
    let pending: MailTarget | undefined;
    let findTime: FindTimeRequest | null = null;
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
        openMail: async (target) => {
            check();
            pending = target;
            location.hash = '#/mail';
        },
        mailTarget: async () => {
            const target = pending;
            pending = undefined;
            return target ? { conversation: target.conversation, compose: target.compose } : null;
        },
        // The demo window reads the pending target when it opens.
        onMailTarget: () => () => {},
        mailUnread: async () => check().unread().items,
        mailFindTime: async (account, message) => {
            findTime = findTimeRequest(check(account).message(mailId(message)), DEMO_ADDRESS);
            location.hash = '#/availability';
        },
        mailOpenLink: async (url) => {
            // eslint-disable-next-line no-alert -- The browser demo has no native dialog.
            if (window.confirm(url)) window.open(url, '_blank', 'noopener');
        },
        mailAutoReply: async (account) => check(account).autoReply(),
        mailAutoReplyOff: async (account) => {
            const mail = check(account);
            // eslint-disable-next-line no-alert -- The browser demo has no native dialog.
            if (!window.confirm('Выключить автоответ? / Turn off automatic replies?')) return false;
            mail.disableAutoReply();
            return true;
        },
        getFindTime: async () => findTime,
        // The demo window reads the pending request when it opens.
        onFindTime: () => () => {},
        // Demo mail only changes through the windows themselves.
        onMailChanged: () => () => {},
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
        mailList: async (account, folder, query, _cursor, filter) =>
            check(account).list(folder, query, filter),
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
            const delivery = demoDelivery(mail, draft);
            const hidden = 'bcc' in draft ? (draft.bcc ?? []) : [];
            const recipients = [...delivery.to, ...(delivery.cc ?? []), ...hidden];

            // eslint-disable-next-line no-alert -- Explicit browser demo has no Electron native dialog.
            const allowed = window.confirm(
                `Демо / Demo\n\n${recipients.join(', ')}\n${delivery.subject}\n\n${delivery.body}\n\nНичего не отправляется / Nothing is sent`,
            );
            if (!allowed) return { status: 'cancelled' };
            return { status: 'sent' };
        },
    };
}
