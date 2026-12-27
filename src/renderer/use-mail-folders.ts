import { useEffect, useState } from 'react';

import { type MailFolderView } from '../shared/mail';

import { api } from './api';
import { ipcMessage } from './hooks';

const SETTLE_MS = 2000;

/** Folders with their unread counts, read again once a run of changes has settled. */
export function useMailFolders(account: string, listRev: number, changes: number) {
    const [folders, setFolders] = useState<MailFolderView[]>([]);
    const [error, setError] = useState('');
    const [settled, setSettled] = useState(0);
    useEffect(() => {
        if (!changes) return;
        const timer = setTimeout(() => setSettled(changes), SETTLE_MS);
        return () => clearTimeout(timer);
    }, [changes]);
    useEffect(() => {
        let alive = true;
        void Promise.resolve().then(async () => {
            if (!alive) return;
            try {
                const result = await api.mailFolders(account);
                if (!alive) return;
                setFolders(result);
                setError('');
            } catch (e) {
                if (alive) setError(ipcMessage(e));
            }
        });
        return () => {
            alive = false;
        };
    }, [account, listRev, settled]);
    return { folders, error };
}
