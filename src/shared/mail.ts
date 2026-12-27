import { type FileAction, type FileResult, type MeetingFile } from './calendar-types';
import { dedupeEmails } from './email';
import {
    MAIL_WINDOW_RECIPIENTS,
    MAIL_WINDOW_SUBJECT,
    mailBody,
    mailRecipients,
    mailSubject,
    type OutgoingMail,
    validMailText,
} from './mail-fields';

export { MAIL_BODY_LIMIT } from './mail-fields';
export const MAIL_PAGE_SIZE = 25;
/** The main process no longer knows a listed item; the window lists again and retries. */
export const MAIL_STALE = 'Обновите список писем / Refresh mail';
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
    isFlagged?: boolean;
    hasAttachments: boolean;
    count?: number;
    preview?: string;
}
export interface MailMessage extends MailSummary {
    body: string;
    to: MailAddress[];
    cc: MailAddress[];
    replyTo: MailAddress[];
    replyToIncomplete?: boolean;
    /** Exchange left some of To or Cc out of this answer. */
    recipientsIncomplete?: boolean;
    attachments?: MeetingFile[];
    attachmentsIncomplete?: boolean;
    truncated?: boolean;
    canExpand?: boolean;
    isDraft?: boolean;
    parentFolderId?: string;
}
export interface MailPage {
    messages: MailSummary[];
    nextOffset?: number;
    cursor?: string;
}
/** What a background check learns: the unread count of the inbox and its first unread page. */
export interface MailCheck {
    unread: number;
    items: MailSummary[];
}
/** One letter of the tray popup, with the account it came to. */
export interface MailUnreadItem extends MailSummary {
    accountId?: string;
    /** Set only when there are several accounts to tell apart. */
    accountLabel?: string;
}
/** A new letter to start: its addresses and subject, never its content. */
export interface MailPrefill {
    to: string[];
    cc: string[];
    subject: string;
    /** People it could not be addressed to. */
    left?: number;
}
/** Where the mail window should go: an account, and a conversation or a new letter in it. */
export interface MailTarget {
    accountId?: string;
    conversation?: string;
    compose?: MailPrefill;
}
export type MailDraft =
    | { kind: 'new'; to: string[]; cc?: string[]; subject: string; body: string }
    | { kind: 'reply'; replyToId: string; body: string }
    | { kind: 'reply_all'; replyToId: string; body: string }
    | { kind: 'forward'; replyToId: string; to: string[]; cc?: string[]; body: string };
export type MailReplyKind = Exclude<MailDraft['kind'], 'new'>;
/** Drafts whose original the main process reads in full before asking to send. */
export type MailFollowUpDraft = Extract<MailDraft, { kind: 'reply_all' | 'forward' }>;
/** Built by the main process. Reply recipients and references never come from the renderer. */
export interface MailDelivery extends OutgoingMail {
    kind: 'new' | 'reply';
    bodyType: 'Text';
    reference?: { id: string; changeKey: string };
}
export type MailSendResult = { status: 'sent' | 'cancelled' | 'uncertain' };
export type MailMark = 'read' | 'unread' | 'flag' | 'unflag';
export type MailEdit = { action: MailMark } | { action: 'move'; folder: string };
export type MailAction = MailEdit['action'];
/** `undo` accompanies a confirmed move that can be taken back. */
export type MailChangeResult = { status: 'changed'; undo?: string } | { status: 'uncertain' };
export interface MailFolderView {
    exchangeId?: string;
    id: string;
    name: string;
    unread: number;
}
export interface MailThreadView {
    messages: MailMessage[];
    incomplete?: boolean;
}

/** The addressing of a letter, without its content. */
export type MailEnvelope = Pick<
    MailMessage,
    'subject' | 'from' | 'to' | 'cc' | 'recipientsIncomplete'
>;

export function isInFolder(
    { parentFolderId }: Pick<MailMessage, 'parentFolderId'>,
    folder: MailFolderView,
) {
    return (
        parentFolderId !== undefined &&
        (parentFolderId === folder.id || parentFolderId === folder.exchangeId)
    );
}

export function canMoveTo(folder: MailFolderView, parent?: string) {
    return !!folder.name && !isInFolder({ parentFolderId: parent }, folder);
}

export interface MailApi {
    mailUndo(account: string, token: string): Promise<MailChangeResult>;
    /** Marks messages read on opening them; kept apart from the user's own actions. */
    mailSeen(account: string, messages: string[]): Promise<void>;
    mailChange(
        account: string,
        messages: string[],
        action: MailAction,
        folder?: string,
    ): Promise<MailChangeResult>;
    mailFolders(account: string): Promise<MailFolderView[]>;
    mailList(account: string, folder: string, query: string, cursor?: string): Promise<MailPage>;
    mailThread(account: string, id: string): Promise<MailThreadView>;
    mailFiles(
        account: string,
        message: string,
        action: FileAction,
        file?: string,
    ): Promise<FileResult>;
    openMail(target?: MailTarget): Promise<void>;
    /**
     * The pending target of the mail window. Its conversation is given out once, when the window is
     * on its account; until then only the account is named.
     */
    mailTarget(account: string): Promise<MailTarget | null>;
    onMailTarget(callback: () => void): () => void;
    /** The latest unread letters, for the tray popup only. */
    mailUnread(): Promise<MailUnreadItem[]>;
    /** Opens the free time search with the people of a letter the window has loaded. */
    mailFindTime(account: string, message: string): Promise<void>;
    /** A background check found something: read what is shown again. */
    onMailChanged(callback: (accountId?: string) => void): () => void;
    mailInbox(account: string, offset: number): Promise<MailPage>;
    mailMessage(account: string, id: string): Promise<MailMessage>;
    mailSend(account: string, draft: MailDraft): Promise<MailSendResult>;
}
export const MAIL_IPC = {
    mailChange: 'owa:mailChange',
    mailUndo: 'owa:mailUndo',
    mailSeen: 'owa:mailSeen',
    mailFolders: 'owa:mailFolders',
    mailList: 'owa:mailList',
    mailThread: 'owa:mailThread',
    mailFiles: 'owa:mailFiles',
    openMail: 'owa:openMail',
    mailTarget: 'owa:mailTarget',
    mailTargeted: 'owa:mailTargeted',
    mailUnread: 'owa:mailUnread',
    mailFindTime: 'owa:mailFindTime',
    mailChanged: 'owa:mailChanged',
    mailInbox: 'owa:mailInbox',
    mailMessage: 'owa:mailMessage',
    mailSend: 'owa:mailSend',
} as const;

export function mailId(raw: unknown): string {
    if (
        typeof raw !== 'string' ||
        raw.length > 2048 ||
        !raw.trim() ||
        /[\t\r\n]/.test(raw) ||
        !validMailText(raw)
    )
        throw new Error('Invalid mail id');
    return raw.trim();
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
    // A forwarded letter speaks for itself.
    const body = mailBody(r.body, r.kind !== 'forward');
    if (r.kind === 'reply' || r.kind === 'reply_all')
        return { kind: r.kind, replyToId: mailId(r.replyToId), body };
    if (r.kind !== 'new' && r.kind !== 'forward') throw new Error('Invalid mail draft');
    const { to, cc } = mailRecipients(r.to, r.cc ?? [], MAIL_WINDOW_RECIPIENTS);
    return r.kind === 'forward'
        ? { kind: 'forward', replyToId: mailId(r.replyToId), to, cc, body }
        : { kind: 'new', to, cc, subject: mailSubject(r.subject, MAIL_WINDOW_SUBJECT), body };
}
/** A letter kept in Sent Items is the user's own: an answer to it goes where it went. */
export function isOwnLetter(
    message: Pick<MailMessage, 'parentFolderId'>,
    sent: MailFolderView | undefined,
) {
    return !!sent && isInFolder(message, sent);
}

const PREFIXED = { Re: /^re:/i, Fw: /^fwd?:/i };

/** Prefixes the subject once, however many times the conversation went back and forth. */
export function answerSubject(prefix: keyof typeof PREFIXED, subject: string) {
    const prefixed = PREFIXED[prefix].test(subject) ? subject : `${prefix}: ${subject}`;
    return prefixed.trim().slice(0, MAIL_WINDOW_SUBJECT);
}
export function replyAddresses({ replyTo, from, to }: MailMessage, own = false): string[] {
    const answered = replyTo.length ? replyTo : [from];
    return (own ? to : answered).map((p) => p.address);
}
/** Who a reply to everyone reaches, for showing it before the confirmation. */
export function replyAllAddresses(message: MailMessage, own = false): string[] {
    const visible = [...message.to, ...message.cc].map((p) => p.address);
    return dedupeEmails([...replyAddresses(message, own), ...visible]);
}
export function replyDelivery(message: MailMessage, body: string, own = false): MailDelivery {
    if (!own && message.replyToIncomplete)
        throw new Error('Не удалось проверить адреса ответа / Cannot verify reply addresses');
    const draft = parseMailDraft({
        kind: 'new',
        to: replyAddresses(message, own),
        subject: answerSubject('Re', message.subject),
        body,
    });
    if (draft.kind !== 'new') throw new Error('Invalid reply');
    return {
        ...draft,
        kind: 'reply',
        cc: [],
        bodyType: 'Text',
        reference: { id: mailId(message.id), changeKey: mailId(message.changeKey) },
    };
}

/** Whether the mail window and everything that leads to it may be shown. */
export function mailAvailable({
    mailEnabled,
    privacyMode,
}: {
    mailEnabled: boolean;
    privacyMode: boolean;
}) {
    return mailEnabled && !privacyMode;
}

function parsePrefill(raw: unknown): MailPrefill | undefined {
    if (raw === undefined) return undefined;
    const { to, cc, subject, left } = raw as MailPrefill;
    return {
        ...mailRecipients(to, cc, MAIL_WINDOW_RECIPIENTS, false),
        subject: mailSubject(subject, MAIL_WINDOW_SUBJECT, false),
        ...(Number.isInteger(left) && left! > 0 && { left }),
    };
}

/** A target from a window: absent, or an optional account with a conversation or a letter. */
export function parseMailTarget(raw: unknown): MailTarget | undefined {
    if (raw === undefined) return undefined;
    const { accountId, conversation, compose } = raw as MailTarget;
    return {
        accountId: accountId === undefined ? undefined : mailId(accountId),
        conversation: conversation === undefined ? undefined : mailId(conversation),
        compose: parsePrefill(compose),
    };
}
