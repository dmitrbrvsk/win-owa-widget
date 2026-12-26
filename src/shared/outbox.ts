import { dedupeEmails, isEmail, parseAddressList } from './email';
import { hasHiddenChars } from './text';

export interface Letter {
    to: string[];
    cc: string[];
    subject: string;
    body: string;
}
export interface Delivery extends Letter {
    undo: 10 | 20 | 30;
    at?: number;
}
export interface OutboxItem {
    id: string;
    subject: string;
    to: string[];
    cc?: string[];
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

function recipients(raw: unknown) {
    if (!Array.isArray(raw) || raw.length > 100 || !raw.every(isEmail))
        throw new Error('Invalid recipients');
    return dedupeEmails(raw);
}

export function parseLetter(input: unknown): Letter {
    if (!input || typeof input !== 'object') throw new Error('Invalid message');
    const { to, cc, subject, body } = input as Letter;
    const addresses = recipients(to);
    const copies = dedupeEmails([...addresses, ...recipients(cc)]).slice(addresses.length);
    if (!addresses.length || addresses.length + copies.length > 100)
        throw new Error('Invalid recipient count');
    if (
        typeof subject !== 'string' ||
        subject.length > 255 ||
        !subject.trim() ||
        /[\r\n]/.test(subject) ||
        hasHiddenChars(subject)
    )
        throw new Error('Invalid subject');
    if (typeof body !== 'string' || body.length > 20_000 || !body.trim() || hasHiddenChars(body))
        throw new Error('Invalid message body');
    return {
        to: addresses,
        cc: copies,
        subject: subject.trim(),
        body: body.replaceAll(/\r\n?/g, '\n'),
    };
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
