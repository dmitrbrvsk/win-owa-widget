import { useMemo, useState } from 'react';

import { MAX_PEOPLE } from '../shared/availability';
import { dedupeEmails, emailKey } from '../shared/email';
import { type Dict } from '../shared/i18n';
import {
    assignAttendeeRole,
    type AttendeeLists,
    type AttendeeRole,
} from '../shared/smart-attendees';

const EMPTY: AttendeeLists = { required: [], optional: [] };

/** Roles are purely local search settings; the combined unique addresses go to Exchange once. */
export function useSmartAttendees(t: Dict, changed: () => void) {
    const [lists, setLists] = useState<AttendeeLists>(EMPTY);
    const [drafts, setDrafts] = useState<Record<AttendeeRole, string>>({
        required: '',
        optional: '',
    });
    const [names, setNames] = useState<Record<string, string>>({});
    const emails = useMemo(() => dedupeEmails([...lists.required, ...lists.optional]), [lists]);
    const taken = useMemo(() => new Set(emails.map(emailKey)), [emails]);
    const hasDraft = !!(drafts.required.trim() || drafts.optional.trim());

    function addPeople(
        role: AttendeeRole,
        addresses: string[],
        picked?: Record<string, string>,
    ): string | null {
        const next = assignAttendeeRole(lists, role, addresses);
        if (!next) return t.availTooMany(MAX_PEOPLE);
        setLists(next);
        if (picked) setNames((n) => ({ ...n, ...picked }));
        changed();
        return null;
    }
    function remove(role: AttendeeRole, email: string) {
        setLists((current) => ({
            ...current,
            [role]: current[role].filter((item) => emailKey(item) !== emailKey(email)),
        }));
        changed();
    }
    /** Starts over with these people: what was added or half typed before goes away. */
    function load(next: AttendeeLists) {
        setLists(next);
        setDrafts({ required: '', optional: '' });
        setNames({});
        changed();
    }
    return {
        lists,
        drafts,
        names,
        emails,
        taken,
        hasDraft,
        apply: (group: string[]) =>
            load({ required: dedupeEmails(group).slice(0, MAX_PEOPLE), optional: [] }),
        load,
        addPeople,
        remove,
        setDraft: (role: AttendeeRole, value: string) =>
            setDrafts((current) => ({ ...current, [role]: value })),
    };
}
