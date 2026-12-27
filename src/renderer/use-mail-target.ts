import { useEffect, useEffectEvent, useState } from 'react';

import { type MailTarget } from '../shared/mail-target';

import { api } from './api';

/**
 * Opens the letter the tray popup or a notification asked for, or starts the one the calendar asked
 * to write. A typed draft comes first: returns what to tell the person while the other one waits.
 */
export function useMailTarget(
    account: string,
    accountId: string | undefined,
    composing: boolean,
    en: boolean,
    open: (target: MailTarget) => void,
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
        else open(target);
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
