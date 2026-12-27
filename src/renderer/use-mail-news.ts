import { useEffect, useEffectEvent } from 'react';

import { api } from './api';

/** Runs `refresh` when the background check found something for the account of this window. */
export function useMailNews(accountId: string | undefined, refresh: () => Promise<void>) {
    const arrive = useEffectEvent((found?: string) => {
        // After a failure the list that is already shown simply stays.
        if (found === accountId) void refresh().catch(() => {});
    });
    useEffect(() => api.onMailChanged((found) => arrive(found)), []);
}
