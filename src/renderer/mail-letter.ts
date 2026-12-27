// What a letter of the mail window is made of, from its first state to what gets sent.
import { type Dict } from '../shared/i18n';
import { type MailDraft, type MailMessage } from '../shared/mail';
import { MAIL_WINDOW_RECIPIENTS } from '../shared/mail-fields';
import {
    type FinishedRecipients,
    NO_RECIPIENTS,
    type Recipients,
} from '../shared/mail-recipient-input';
import { type MailPrefill } from '../shared/mail-target';

export interface Compose {
    kind: MailDraft['kind'];
    source?: MailMessage;
    /** The source is the user's own letter, so the answer goes to its recipients. */
    own?: boolean;
    /** What a new letter asked for from elsewhere starts with. */
    prefill?: MailPrefill;
}

export interface Fields {
    recipients: Recipients;
    subject: string;
    body: string;
}

/** A letter starts with the signature, leaving the lines above it to write in. */
export function startFields({ prefill }: Compose, signature: string): Fields {
    return {
        recipients: prefill ? { ...NO_RECIPIENTS, to: prefill.to, cc: prefill.cc } : NO_RECIPIENTS,
        subject: prefill?.subject ?? '',
        body: signature ? `\n\n${signature}` : '',
    };
}

/** Everything a person can fill in, to tell an untouched letter from a written one. */
export function written({ recipients, subject, body }: Fields) {
    const { to, cc, bcc, toDraft, ccDraft, bccDraft } = recipients;
    return [to, cc, bcc, toDraft, ccDraft, bccDraft, subject, body].join('\n').trim();
}

type People = Extract<FinishedRecipients, { to: string[] }>;

export const NOBODY: People = { to: [], cc: [], bcc: [] };

/** A new letter and a forward are addressed by hand; a reply takes its addresses from the letter. */
export const isAddressed = (kind: MailDraft['kind']) => kind === 'new' || kind === 'forward';

export function recipientProblem(
    problem: Exclude<FinishedRecipients, People>,
    t: Dict,
    en: boolean,
) {
    if ('invalid' in problem) return t.peopleBadAddress(problem.invalid);
    if ('tooMany' in problem) return t.peopleTooMany(MAIL_WINDOW_RECIPIENTS);
    return en ? 'Add a recipient.' : 'Добавьте получателя.';
}

export function draftOf(
    { kind, source }: Compose,
    { subject, body }: Fields,
    { to, cc, bcc }: People,
): MailDraft {
    const people = { to, ...(cc.length > 0 && { cc }), ...(bcc.length > 0 && { bcc }) };
    if (kind === 'new') return { kind, ...people, subject, body };
    const replyToId = source!.id;
    return kind === 'forward' ? { kind, replyToId, ...people, body } : { kind, replyToId, body };
}

export function sentNotice(demo: boolean, en: boolean) {
    if (demo)
        return en
            ? 'Demo complete. No email sent.'
            : 'Демонстрация завершена. Письмо не отправлено.';
    return en
        ? 'Sent. A copy is saved in Sent Items.'
        : 'Письмо отправлено. Копия сохранена в «Отправленных».';
}
