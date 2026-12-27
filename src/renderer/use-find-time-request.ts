import { useEffect, useRef, useState } from 'react';

import { type FindTimeRequest } from '../shared/find-time';
import { type AttendeeLists } from '../shared/smart-attendees';

import { api } from './api';

/** Fills the search with the people of the letter it was opened from, now or later. */
export function useFindTimeRequest(load: (lists: AttendeeLists) => void) {
    const [request, setRequest] = useState<FindTimeRequest | null>(null);
    // `load` is new on every render, and the subscription must not be.
    const apply = useRef(load);
    useEffect(() => {
        apply.current = load;
    });
    useEffect(() => {
        let current = true;
        const take = (next: FindTimeRequest | null) => {
            if (!current || !next) return;
            setRequest(next);
            apply.current({ required: next.required, optional: next.optional });
        };
        // Without an answer the search simply starts empty, as when it is opened from the tray.
        void api
            .getFindTime()
            .then(take)
            .catch(() => {});
        const stop = api.onFindTime(take);
        return () => {
            current = false;
            stop();
        };
    }, []);
    return request;
}
