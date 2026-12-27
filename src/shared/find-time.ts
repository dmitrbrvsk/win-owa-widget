// The free time search opened from a letter: who takes part and what the meeting is called.
import { MAX_PEOPLE } from './availability-slots';
import { emailKey, isEmail } from './email';
import { type MailEnvelope } from './mail';
import { MAX_MEETING_TITLE } from './validate-meetings';

export interface FindTimeRequest {
    title: string;
    required: string[];
    optional: string[];
    /** People of the letter the search does not take: over the limit or without an address. */
    left: number;
    /** The letter itself does not list everyone it went to. */
    hidden: boolean;
}

/** "Re:", "Fw:" and "Fwd:" in front of a subject, however many. */
const PREFIXES = /^(?:\s*(?:re|fwd?)\s*:)*\s*/i;

/** The sender and "To" are required, "Cc" optional; the user's own address is never listed. */
export function findTimeRequest(mail: MailEnvelope, own?: string): FindTimeRequest {
    const seen = new Set(own ? [emailKey(own)] : []);
    let unaddressed = 0;
    const pick = (people: MailEnvelope['to']) =>
        people.flatMap(({ address, name }) => {
            const key = emailKey(address || name);
            if (!key || seen.has(key)) return [];
            seen.add(key);
            if (isEmail(address)) return [address];
            unaddressed += 1;
            return [];
        });
    const required = pick([mail.from, ...mail.to]);
    const optional = pick(mail.cc);
    const kept = required.slice(0, MAX_PEOPLE);
    const keptOptional = optional.slice(0, MAX_PEOPLE - kept.length);
    return {
        title: mail.subject.replace(PREFIXES, '').slice(0, MAX_MEETING_TITLE),
        required: kept,
        optional: keptOptional,
        left: required.length + optional.length - kept.length - keptOptional.length + unaddressed,
        hidden: !!mail.recipientsIncomplete,
    };
}
