// Who a letter typed in the mail window goes to: the chips of "To", "Cc" and "Bcc" and the text still typed.
import { dedupeEmails, emailKey, parseAddressList, unsendablePart } from './email';
import { MAIL_WINDOW_RECIPIENTS } from './mail-fields';

const BOXES = ['to', 'cc', 'bcc'] as const;
export type RecipientBox = (typeof BOXES)[number];

export interface Recipients {
    to: string[];
    cc: string[];
    bcc: string[];
    /** Text typed but not yet turned into a chip: "Send" takes it along. */
    toDraft: string;
    ccDraft: string;
    bccDraft: string;
}

export const NO_RECIPIENTS: Recipients = {
    to: [],
    cc: [],
    bcc: [],
    toDraft: '',
    ccDraft: '',
    bccDraft: '',
};

export type FinishedRecipients =
    Record<RecipientBox, string[]> | { invalid: string } | { empty: true } | { tooMany: true };

const count = (value: Record<RecipientBox, string[]>) =>
    BOXES.reduce((total, box) => total + value[box].length, 0);

/** Puts addresses into one box, taking them out of the others; `null` when that is too many. */
export function addRecipients(
    value: Recipients,
    box: RecipientBox,
    emails: readonly string[],
): Recipients | null {
    const added = new Set(emails.map(emailKey));
    const next = { ...value };
    for (const name of BOXES)
        next[name] =
            name === box
                ? dedupeEmails([...value[name], ...emails])
                : value[name].filter((email) => !added.has(emailKey(email)));
    return count(next) > MAIL_WINDOW_RECIPIENTS ? null : next;
}

/** The lists to send, or what stands in the way; an address stays in the first box that names it. */
export function finishRecipients(value: Recipients): FinishedRecipients {
    const lists: Record<RecipientBox, string[]> = { to: [], cc: [], bcc: [] };
    const named: string[] = [];
    for (const box of BOXES) {
        const draft = value[`${box}Draft`];
        const lost = unsendablePart(draft);
        if (lost !== undefined) return { invalid: lost };
        const all = dedupeEmails([...named, ...value[box], ...parseAddressList(draft).addresses]);
        lists[box] = all.slice(named.length);
        named.push(...lists[box]);
    }
    if (!lists.to.length) return { empty: true };
    if (count(lists) > MAIL_WINDOW_RECIPIENTS) return { tooMany: true };
    return lists;
}
