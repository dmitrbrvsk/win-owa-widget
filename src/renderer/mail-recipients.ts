import { dedupeEmails, parseAddressList } from '../shared/email';
import { MAIL_RECIPIENT_LIMIT } from '../shared/mail';

/** Addresses of a field, also as Outlook copies them, and what was meant as one but is not. */
function readField(field: string) {
    const { addresses, invalid } = parseAddressList(field);
    // Only "Name <address>" carries names; elsewhere every word is meant as an address.
    const meant = field.includes('<')
        ? Array.from(field.matchAll(/<([^<>]*)>/g), (match) => match[1])
        : field.split(/[\s,;]+/);
    const stray = meant.filter((word) => word && !word.includes('@'));
    return { addresses, wrong: [...invalid, ...stray] };
}

/** The recipients as typed, or the reason the letter cannot go to them, in the window's language. */
export function readRecipients(toField: string, ccField: string, en: boolean) {
    const to = readField(toField);
    const cc = readField(ccField);
    const [wrong] = [...to.wrong, ...cc.wrong];
    const people = { to: to.addresses, cc: cc.addresses };
    if (wrong)
        return { ...people, problem: (en ? 'Check the address: ' : 'Проверьте адрес: ') + wrong };
    if (dedupeEmails([...people.to, ...people.cc]).length <= MAIL_RECIPIENT_LIMIT)
        return { ...people, problem: '' };
    return {
        ...people,
        problem: en
            ? `A letter can have up to ${MAIL_RECIPIENT_LIMIT} recipients`
            : `В письме может быть не больше ${MAIL_RECIPIENT_LIMIT} получателей`,
    };
}
