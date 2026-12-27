import { useState } from 'react';

import { type MailFilter } from '../shared/mail';

/** Which letters the window lists: a folder, a search in it or everywhere, and a filter. */
export function useMailScope() {
    const [folder, setFolder] = useState('inbox');
    const [query, setQuery] = useState('');
    const [all, setAll] = useState(false);
    const [filter, setFilter] = useState<MailFilter>('all');
    const [visit, revisit] = useState(0);
    const everywhere = all && !!query;
    return {
        folder,
        query,
        all,
        visit,
        everywhere,
        scope: everywhere ? 'msgfolderroot' : folder,
        searching: !!query,
        // Search results are not filtered, so none is shown as chosen while searching.
        filter: query ? 'all' : filter,
        setFilter,
        search(text: string, inAll: boolean) {
            setAll(inAll);
            setQuery(text);
        },
        showFolder(id: string) {
            setAll(false);
            setFilter('all');
            setFolder(id);
            revisit((value) => value + 1);
            setQuery('');
        },
    };
}
