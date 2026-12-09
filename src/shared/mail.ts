import { emailKey, isEmail } from './email';

export const MAIL_PAGE_SIZE = 25;
export const MAIL_BODY_LIMIT = 20_000;
export interface MailAddress {
    name: string;
    address: string;
}
export interface MailSummary {
    id: string;
    changeKey: string;
    subject: string;
    from: MailAddress;
    received: string;
    isRead: boolean;
    hasAttachments: boolean;
}
export interface MailMessage extends MailSummary {
    body: string;
    to: MailAddress[];
    replyTo: MailAddress[];
}
export interface MailPage {
    messages: MailSummary[];
    nextOffset?: number;
}
export type MailDraft =
    | { kind: 'new'; to: string[]; subject: string; body: string }
    | { kind: 'reply'; replyToId: string; body: string };
/** Built by the main process. Reply recipients and references never come from the renderer. */
export interface MailDelivery {
    to: string[];
    subject: string;
    body: string;
    reference?: { id: string; changeKey: string };
}
export type MailSendResult = { status: 'sent' | 'cancelled' | 'uncertain' };
export interface MailApi {
    openMail(): Promise<void>;
    mailInbox(account: string, offset: number): Promise<MailPage>;
    mailMessage(account: string, id: string): Promise<MailMessage>;
    mailSend(account: string, draft: MailDraft): Promise<MailSendResult>;
}
export const MAIL_IPC = {
    openMail: 'owa:openMail',
    mailInbox: 'owa:mailInbox',
    mailMessage: 'owa:mailMessage',
    mailSend: 'owa:mailSend',
} as const;

function field(raw: unknown, limit: number, multiline = false): string {
    if (typeof raw !== 'string' || raw.length > limit || !raw.trim())
        throw new Error('Проверьте поля письма / Check message fields');
    const badControls = [...raw].some((c) => {
        const code = c.codePointAt(0)!;
        return code === 127 || (code < 32 && (!multiline || ![9, 10, 13].includes(code)));
    });
    if (
        badControls ||
        /[\u202A-\u202E\u2066-\u2069\uFFFE\uFFFF]/u.test(raw) ||
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(raw)
    )
        throw new Error('Недопустимые символы / Invalid characters');
    return multiline ? raw : raw.trim();
}
export function mailId(raw: unknown): string {
    return field(raw, 2048);
}
export function mailOffset(raw: unknown): number {
    if (!Number.isInteger(raw) || (raw as number) < 0 || (raw as number) > 10_000)
        throw new Error('Недопустимая страница / Invalid page');
    return raw as number;
}
export function parseMailDraft(raw: unknown): MailDraft {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new Error('Invalid mail draft');
    const r = raw as Record<string, unknown>;
    const body = field(r.body, MAIL_BODY_LIMIT, true);
    if (r.kind === 'reply') return { kind: 'reply', replyToId: mailId(r.replyToId), body };
    if (
        r.kind !== 'new' ||
        !Array.isArray(r.to) ||
        !r.to.length ||
        r.to.length > 20 ||
        !r.to.every(isEmail)
    )
        throw new Error('Нужно от 1 до 20 адресов / Enter 1–20 email addresses');
    return {
        kind: 'new',
        to: [...new Map(r.to.map((a: string) => [emailKey(a), a])).values()],
        subject: field(r.subject, 200),
        body,
    };
}
export function replyDelivery(message: MailMessage, body: string): MailDelivery {
    const to = message.replyTo.length
        ? message.replyTo.map((p) => p.address)
        : [message.from.address];
    const draft = parseMailDraft({
        kind: 'new',
        to,
        subject: `Re: ${message.subject || '(без темы)'}`.slice(0, 200),
        body,
    });
    if (draft.kind !== 'new') throw new Error('Invalid reply');
    return { ...draft, reference: { id: message.id, changeKey: message.changeKey } };
}
