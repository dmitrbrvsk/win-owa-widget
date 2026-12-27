// Where the mail window is asked to go, and whether it may be asked at all.
import { mailId } from './mail';
import {
    MAIL_WINDOW_RECIPIENTS,
    MAIL_WINDOW_SUBJECT,
    mailRecipients,
    mailSubject,
} from './mail-fields';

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
