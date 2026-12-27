import { useEffect, useEffectEvent, useState } from 'react';

import { api } from './api';

/**
 * Opens the letter the tray popup or a notification asked for. A typed draft comes first: returns
 * what to tell the person while the letter waits for it to be closed.
 */
export function useMailTarget(
    account: string,
    accountId: string | undefined,
    composing: boolean,
    en: boolean,
    open: (conversation: string) => void,
) {
    const [arrivals, setArrivals] = useState(0);
    const [waiting, setWaiting] = useState(false);
    const follow = useEffectEvent(async () => {
        const target = await api.mailTarget(account);
        setWaiting(false);
        if (!target) return;
        // The window shows the other account next and asks again from there.
        if (target.accountId && target.accountId !== accountId)
            await api.selectAccount(target.accountId);
        else if (target.conversation) open(target.conversation);
    });
    const arrive = useEffectEvent(() => {
        if (composing) setWaiting(true);
        setArrivals((value) => value + 1);
    });
    useEffect(() => api.onMailTarget(() => arrive()), []);
    useEffect(() => {
        if (composing) return;
        // Mail switched off or another account meanwhile: there is nothing to open.
        void follow().catch(() => {});
    }, [composing, arrivals]);
    if (!waiting || !composing) return '';
    return en
        ? 'The letter opens after you close the draft'
        : 'Письмо откроется, когда вы закроете черновик';
}
