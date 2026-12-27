import { isEmail, normalizeEmail } from '../shared/email';
import {
    answerSubject,
    type MailDraft,
    type MailFollowUpDraft,
    type MailMessage,
    replyAddresses,
    replyDelivery,
} from '../shared/mail';

import { type MessageHandle } from './mcp/mail-handles';
import { type MailBackend } from './mail-backend';
import { type MailDraft as OutgoingDraft } from './mail-confirm';

/** Exchange fills in the recipients of a reply to everyone, so they must be fully known. */
function assertEveryoneKnown({ incomplete, recipients, replyTo }: MessageHandle) {
    if (incomplete || !recipients.length || !replyTo.length || !replyTo.every(isEmail))
        throw new Error('Не удалось проверить всех получателей / Cannot verify all recipients');
}

export function followUp(draft: MailFollowUpDraft, source: MessageHandle): OutgoingDraft {
    const forward = draft.kind === 'forward';
    if (!forward) assertEveryoneKnown(source);
    else if (source.filesIncomplete)
        throw new Error('Не удалось проверить вложения / Cannot verify the attachments');
    return {
        kind: draft.kind,
        to: forward ? draft.to : [],
        cc: forward ? (draft.cc ?? []) : [],
        bcc: forward ? draft.bcc : undefined,
        subject: answerSubject(forward ? 'Fw' : 'Re', source.subject),
        body: draft.body,
        bodyType: 'Text',
        reference: source.ref,
        original: source,
    };
}

/** Everything about the letter but its text comes from the server, not from the window. */
export async function composeMail(
    backend: MailBackend,
    draft: MailDraft,
    own: boolean,
): Promise<OutgoingDraft> {
    if (draft.kind === 'new') return { ...draft, cc: draft.cc ?? [], bodyType: 'Text' };
    if (draft.kind === 'reply')
        return replyDelivery(await backend.mailMessage(draft.replyToId), draft.body, own);
    return followUp(draft, await backend.original(draft.replyToId));
}

/** How many people receive the letter; a reply to everyone names none of them itself. */
export function addresseeCount({ kind, to, cc, bcc, original }: OutgoingDraft): number {
    if (kind !== 'reply_all' || !original) return to.length + cc.length + (bcc?.length ?? 0);
    return new Set([...original.replyTo, ...original.recipients].map(normalizeEmail)).size;
}

/** The Electron demo has no Exchange to read the original from. */
export function demoOriginal(message: MailMessage): MessageHandle {
    const files = message.attachments ?? [];
    return {
        ref: { id: message.id, changeKey: message.changeKey },
        sender: message.from.address,
        replyTo: replyAddresses(message),
        subject: message.subject,
        recipients: [...message.to, ...message.cc].map((p) => p.address),
        incomplete: false,
        received: message.received,
        excerpt: message.body.split('\n', 1)[0],
        files: files.map((file) => file.name),
        fileCount: files.length,
        attachmentList: '',
        bodyHash: '',
    };
}
