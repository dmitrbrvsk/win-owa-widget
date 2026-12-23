import { useEffect, useState } from 'react';

import { shareRequest } from '../shared/shareTime';
import { type AvailabilityResult } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';

export function useTeam(source: string | undefined, emails: string[]) {
    const [visible, setVisible] = useState(!document.hidden);
    const key = visible ? emails.join(',') : '';
    const [result, setResult] = useState<{
        key: string;
        value: AvailabilityResult;
        updated: Date;
    }>();
    const [error, setError] = useState('');
    useEffect(() => {
        const update = () => {
            if (document.hidden) {
                setResult(undefined);
                setError('');
            }
            setVisible(!document.hidden);
        };
        document.addEventListener('visibilitychange', update);
        return () => document.removeEventListener('visibilitychange', update);
    }, []);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!key) return;
        let alive = true;
        let timer: ReturnType<typeof setTimeout>;
        const load = async () => {
            try {
                const value = await api.getAvailability(
                    { ...shareRequest(new Date(), 7), emails: key.split(',') },
                    source,
                );
                if (alive) {
                    setResult({ value, key, updated: new Date() });
                    setError('');
                }
            } catch (cause) {
                if (alive) {
                    setResult(undefined);
                    setError(ipcMessage(cause));
                }
            } finally {
                if (alive)
                    timer = setTimeout(() => {
                        void load();
                    }, 120_000);
            }
        };
        const first = setTimeout(() => {
            void load();
        }, 350);
        return () => {
            alive = false;
            clearTimeout(first);
            clearTimeout(timer);
        };
    }, [source, key, attempt]);
    return {
        result: result?.key === key ? result : undefined,
        error,
        refresh: () => setAttempt((x) => x + 1),
    };
}
