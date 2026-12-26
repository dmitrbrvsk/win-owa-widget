import { useEffect, useState } from 'react';

import { SnapshotReceiver } from '../shared/snapshot-receiver';
import { type SnapshotMessage } from '../shared/snapshot-types';
import { type Snapshot } from '../shared/types';

import { api } from './api';

/** The first snapshot, or the reason it never came: a page must never stay silently blank. */
export function useSnapshot(): { snap: Snapshot | null; error: string | null } {
    const [snap, setSnap] = useState<Snapshot | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let alive = true;
        const receiver = new SnapshotReceiver();
        const apply = (value: Snapshot | SnapshotMessage) => {
            if (!alive) return;
            if ('sequence' in value) {
                const next = receiver.accept(value);
                if (next) setSnap(next);
                else if (!receiver.current) void load(0);
            } else setSnap(value); // Explicit browser demo emits ordinary full snapshots.
            setError(null);
        };
        function load(attempt: number) {
            return api
                .getSnapshot()
                .then(apply)
                .catch((e) => {
                    if (!alive) return;
                    if (attempt < 3) setTimeout(() => load(attempt + 1), 400 * (attempt + 1));
                    else setError(e instanceof Error ? e.message : String(e));
                });
        }
        void load(0);
        const off = api.onSnapshot(apply);
        return () => {
            alive = false;
            off();
        };
    }, []);
    return { snap, error };
}

/** Sets data-theme from the settings; "system" follows the OS preference. */
export function useTheme(snap: Snapshot | null) {
    const pref = snap?.settings.theme ?? 'system';
    useEffect(() => {
        const apply = () => {
            const dark =
                pref === 'dark' ||
                (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
            document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        };
        apply();
        const mq = matchMedia('(prefers-color-scheme: dark)');
        mq.addEventListener('change', apply);
        return () => mq.removeEventListener('change', apply);
    }, [pref]);
}
