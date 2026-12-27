import { parseAddressList } from './email';
import { type Letter, mailBody, mailRecipients, mailSubject } from './mail-fields';

export type { Letter } from './mail-fields';

export interface Delivery extends Letter {
    undo: 10 | 20 | 30;
    at?: number;
}
export interface OutboxItem {
    id: string;
    subject: string;
    to: string[];
    due: number;
    status: 'waiting' | 'sending' | 'unknown' | 'failed';
}
export interface OutboxApi {
    queueLetter(account: string, input: Delivery): Promise<OutboxItem | null>;
    cancelLetter(account: string, id: string): Promise<Letter>;
    listLetters(account: string): Promise<OutboxItem[]>;
    warnOrganizer(id: string, minutes: 5 | 10 | 15): Promise<boolean>;
}
/**
 * Reads a typed or pasted list, with or without display names. Anything that is not an address is
 * returned in `invalid`: a mistyped recipient must never be dropped silently.
 */
export function readRecipients(text: string) {
    const { addresses } = parseAddressList(text);
    const items = text.split(/[;,\n]/).map((item) => item.trim());
    const invalid = items.filter((item, i) => {
        if (!item) return false;
        const read = parseAddressList(item);
        if (read.invalid.length) return true;
        // "Surname, Name <address>": the first half belongs to the next item.
        return !read.addresses.length && !/^[^@<]+<[^<>]+>$/.test(items[i + 1] ?? '');
    });
    return { addresses, invalid };
}

export function parseLetter(input: unknown): Letter {
    if (!input || typeof input !== 'object') throw new Error('Invalid message');
    const { to, cc, subject, body } = input as Letter;
    return { ...mailRecipients(to, cc), subject: mailSubject(subject), body: mailBody(body) };
}

export function dueTime(input: Delivery, now: number) {
    if (![10, 20, 30].includes(input.undo)) throw new Error('Invalid undo interval');
    if (input.at === undefined) return now + input.undo * 1000;
    if (
        !Number.isSafeInteger(input.at) ||
        input.at < now + 10_000 ||
        !Number.isFinite(new Date(input.at).getTime())
    )
        throw new Error('Choose a future time / Выберите время в будущем');
    return input.at;
}
