// Who a letter typed in the mail window goes to: the chips of "To" and "Cc" and the text still typed.
import { dedupeEmails, emailKey, parseAddressList } from './email';
import { MAIL_WINDOW_RECIPIENTS } from './mail-fields';

export type RecipientBox = 'to' | 'cc';

export interface Recipients {
    to: string[];
    cc: string[];
    /** Text typed but not yet turned into a chip: "Send" takes it along. */
    toDraft: string;
    ccDraft: string;
}

export const NO_RECIPIENTS: Recipients = { to: [], cc: [], toDraft: '', ccDraft: '' };

export type FinishedRecipients =
    { to: string[]; cc: string[] } | { invalid: string } | { empty: true } | { tooMany: true };

/** Puts addresses into one box, taking them out of the other; `null` when that is too many. */
export function addRecipients(
    value: Recipients,
    box: RecipientBox,
    emails: readonly string[],
): Recipients | null {
    const other = box === 'to' ? 'cc' : 'to';
    const added = new Set(emails.map(emailKey));
    const next = {
        ...value,
        [box]: dedupeEmails([...value[box], ...emails]),
        [other]: value[other].filter((email) => !added.has(emailKey(email))),
    };
    return next.to.length + next.cc.length > MAIL_WINDOW_RECIPIENTS ? null : next;
}

/** The lists to send, or what stands in the way. */
export function finishRecipients({ to, cc, toDraft, ccDraft }: Recipients): FinishedRecipients {
    const lists: string[][] = [];
    for (const [chips, draft] of [
        [to, toDraft],
        [cc, ccDraft],
    ] as const) {
        const { addresses, invalid, hadText } = parseAddressList(draft);
        if (invalid.length || (hadText && !addresses.length))
            return { invalid: invalid[0] ?? draft.trim().slice(0, 60) };
        lists.push(dedupeEmails([...chips, ...addresses]));
    }
    const [direct, copied] = lists;
    const copies = dedupeEmails([...direct, ...copied]).slice(direct.length);
    if (!direct.length) return { empty: true };
    if (direct.length + copies.length > MAIL_WINDOW_RECIPIENTS) return { tooMany: true };
    return { to: direct, cc: copies };
}
