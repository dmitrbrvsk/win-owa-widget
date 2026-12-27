import { dedupeEmails, isEmail } from './email';
import { hasHiddenChars } from './text';

export const MAIL_BODY_LIMIT = 20_000;
/** Addresses one letter typed in the mail window may have, "To" and "Cc" together. */
export const MAIL_WINDOW_RECIPIENTS = 20;
export const MAIL_WINDOW_SUBJECT = 200;
export const MAIL_SIGNATURE_LIMIT = 1000;

export interface Letter {
    to: string[];
    cc: string[];
    subject: string;
    body: string;
}

export interface MailItemRef {
    id: string;
    changeKey?: string;
}

/** Built in the main process. The renderer cannot supply references for Exchange actions. */
export interface OutgoingMail extends Letter {
    kind: 'new' | 'reply' | 'reply_all' | 'forward';
    /** Hidden copies. */
    bcc?: string[];
    reference?: MailItemRef;
    bodyType?: 'Text' | 'HTML';
}

export function validMailText(value: string) {
    return !hasHiddenChars(value) && !/[\uFFFE\uFFFF\uD800-\uDFFF]/u.test(value);
}

export function mailBody(value: unknown, required = true): string {
    if (
        typeof value !== 'string' ||
        value.length > MAIL_BODY_LIMIT ||
        (required && !value.trim()) ||
        !validMailText(value)
    )
        throw new Error('Invalid message body');
    return value.replaceAll(/\r\n?/g, '\n');
}

export function mailSubject(value: unknown, limit = 255, required = true): string {
    if (
        typeof value !== 'string' ||
        value.length > limit ||
        (required && !value.trim()) ||
        /[\r\n\t]/.test(value) ||
        !validMailText(value)
    )
        throw new Error('Invalid subject');
    return value.trim();
}

function addresses(raw: unknown, limit: number) {
    if (!Array.isArray(raw) || raw.length > limit || !Array.from(raw).every(isEmail))
        throw new Error('Invalid recipients');
    return dedupeEmails(raw);
}

/** Keep the first spelling, including when a copy repeats a primary recipient. */
export function mailRecipients(to: unknown, cc: unknown, limit = 100, requireTo = true) {
    const direct = addresses(to, limit);
    const copies = dedupeEmails([...direct, ...addresses(cc, limit)]).slice(direct.length);
    if ((requireTo && !direct.length) || direct.length + copies.length > limit)
        throw new Error('Invalid recipient count');
    return { to: direct, cc: copies };
}

/** Hidden copies beside what `mailRecipients` gave: who is named in the open stays there. */
export function mailHiddenCopies(
    { to, cc }: Pick<Letter, 'to' | 'cc'>,
    bcc: unknown,
    limit: number,
) {
    const open = [...to, ...cc];
    const hidden = dedupeEmails([...open, ...addresses(bcc, limit)]).slice(open.length);
    if (open.length + hidden.length > limit) throw new Error('Invalid recipient count');
    return hidden;
}
