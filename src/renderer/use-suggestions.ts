import { useEffect, useMemo, useRef, useState } from 'react';

import { type Dict } from '../shared/i18n';
import { matchPeople, mergeSuggestions } from '../shared/meeting-form';
import { type PersonSuggestion } from '../shared/types';

import { api } from './api';

export const MIN_QUERY = 2;

const DEBOUNCE_MS = 250;

const MAX_SUGGESTIONS = 8;

/**
 * Suggestions for what is being typed: people from the meetings already loaded show at once, the
 * server directory follows after a short pause. An answer to an older query is dropped.
 */
export function useSuggestions(
    query: string,
    local: readonly PersonSuggestion[],
    exclude: ReadonlySet<string>,
    demoLocale?: Dict,
    source?: string,
) {
    const q = query.trim();
    const [remote, setRemote] = useState<PersonSuggestion[]>([]);
    const [settledFor, setSettledFor] = useState('');
    const latest = useRef(0);
    // A cleared query invalidates cached suggestions before the next request starts.
    if (q.length < MIN_QUERY && (remote.length > 0 || settledFor)) {
        setRemote([]);
        setSettledFor('');
    }

    useEffect(() => {
        if (q.length < MIN_QUERY) {
            latest.current += 1;
            return;
        }
        latest.current += 1;
        const id = latest.current;
        const timer = setTimeout(() => {
            void api
                .resolvePeople(q, source)
                .catch(() => [] as PersonSuggestion[])
                .then((people) => {
                    if (id !== latest.current) return;
                    setRemote(people);
                    setSettledFor(q);
                })
                .catch(() => {
                    /* Directory errors are already represented by an empty suggestion list. */
                });
        }, DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [q, demoLocale, source]);

    const lower = q.toLowerCase();
    // While the new answer is on its way the old one stays, narrowed to what still matches.
    const remoteNow = useMemo(
        () =>
            settledFor === q
                ? remote
                : remote.filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(lower)),
        [remote, settledFor, q, lower],
    );
    const items = useMemo(
        () =>
            q.length < MIN_QUERY
                ? []
                : mergeSuggestions(
                      matchPeople(local, q, exclude, MAX_SUGGESTIONS),
                      remoteNow,
                      exclude,
                      MAX_SUGGESTIONS,
                  ),
        [q, local, remoteNow, exclude],
    );
    return { items, searching: q.length >= MIN_QUERY && settledFor !== q };
}
