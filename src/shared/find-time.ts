// The free time search opened from a letter: who takes part and what the meeting is called.
import { pickInvitees } from './invitees';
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
    return {
        ...pickInvitees([mail.from, ...mail.to], mail.cc, own),
        title: mail.subject.replace(PREFIXES, '').slice(0, MAX_MEETING_TITLE),
        hidden: !!mail.recipientsIncomplete,
    };
}
