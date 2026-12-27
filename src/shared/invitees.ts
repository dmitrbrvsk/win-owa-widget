// Who of the people of a letter or a meeting can be invited or written to.
import { MAX_PEOPLE } from './availability-slots';
import { emailKey, isEmail } from './email';
import { type MailAddress } from './mail';

/** Each person once and never the user; at most 20, the required ones first. */
export function pickInvitees(required: MailAddress[], optional: MailAddress[], own?: string) {
    const seen = new Set(own ? [emailKey(own)] : []);
    let unaddressed = 0;
    const pick = (people: MailAddress[]) =>
        people.flatMap(({ address, name }) => {
            const key = emailKey(address || name);
            if (!key || seen.has(key)) return [];
            seen.add(key);
            if (isEmail(address)) return [address];
            unaddressed += 1;
            return [];
        });
    const first = pick(required);
    const rest = pick(optional);
    const kept = first.slice(0, MAX_PEOPLE);
    const keptOptional = rest.slice(0, MAX_PEOPLE - kept.length);
    return {
        required: kept,
        optional: keptOptional,
        /** Those over the limit or without an address. */
        left: first.length + rest.length - kept.length - keptOptional.length + unaddressed,
    };
}
