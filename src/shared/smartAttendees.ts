import { MAX_PEOPLE } from './availability';
import { dedupeEmails, emailKey } from './email';

export type AttendeeRole = 'required' | 'optional';
export type AttendeeLists = Record<AttendeeRole, string[]>;

/** A case-insensitive address can have only one role. Adding an existing address to the
 * other list explicitly moves it without using another mailbox in the query. */
export function assignAttendeeRole(
    lists: AttendeeLists,
    role: AttendeeRole,
    addresses: readonly string[],
): AttendeeLists | null {
    const opposite = role === 'required' ? 'optional' : 'required';
    const target = dedupeEmails([...lists[role], ...addresses]);
    const keys = new Set(target.map(emailKey));
    const other = lists[opposite].filter((email) => !keys.has(emailKey(email)));
    if (target.length + other.length > MAX_PEOPLE) return null;
    return { ...lists, [role]: target, [opposite]: other };
}
