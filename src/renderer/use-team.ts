import { useEffect, useState } from 'react';

import { shareRequest } from '../shared/share-time';
import { type AvailabilityResult } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';

export function usePageVisible() {
    const [visible, setVisible] = useState(!document.hidden);
    useEffect(() => {
        const update = () => setVisible(!document.hidden);
        document.addEventListener('visibilitychange', update);
        return () => document.removeEventListener('visibilitychange', update);
    }, []);
    return visible;
}

export function useTeam(source: string | undefined, emails: string[]) {
    const visible = usePageVisible();
    const key = visible ? emails.join(',') : '';
    const [result, setResult] = useState<{
        value: AvailabilityResult;
        updated: Date;
    }>();
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const scope = JSON.stringify([source, key]);
    const [previousKey, setPreviousKey] = useState(scope);
    if (previousKey !== scope) {
        setPreviousKey(scope);
        setLoading(false);
        setResult(undefined);
        setError('');
    }
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!key) return;
        let alive = true;
        let timer: ReturnType<typeof setTimeout>;
        const load = async () => {
            if (!alive || document.hidden) return;
            setLoading(true);
            try {
                const value = await api.getAvailability(
                    { ...shareRequest(new Date(), 7), emails: key.split(',') },
                    source,
                );
                if (alive) {
                    setResult({ value, updated: new Date() });
                    setError('');
                }
            } catch (cause) {
                if (alive) {
                    setResult(undefined);
                    setError(ipcMessage(cause));
                }
            } finally {
                if (alive) {
                    setLoading(false);
                    timer = setTimeout(() => {
                        void load();
                    }, 120_000);
                }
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
        result,
        error,
        loading,
        refresh: () => {
            if (!loading) setAttempt((x) => x + 1);
        },
    };
}
