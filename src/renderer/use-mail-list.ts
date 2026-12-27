import { useCallback, useEffect, useRef, useState } from 'react';

import { type MailEdit, type MailFilter, type MailPage, type MailSummary } from '../shared/mail';

import { api } from './api';
import { ipcMessage } from './hooks';
import { applyEdit } from './mail-rows';

/** The one-message-at-a-time EWS view of the inbox, offered next to the real folders. */
export const CLASSIC_FOLDER = ':ews';

interface ListState {
    key: string;
    rows: MailSummary[];
    next?: string | number;
    loading: boolean;
    error: string;
}

const blank = (key: string): ListState => ({ key, rows: [], loading: true, error: '' });

function appended(rows: MailSummary[], page: MailPage) {
    const seen = new Set(rows.map((row) => row.id));
    return [...rows, ...page.messages.filter((message) => !seen.has(message.id))];
}

/** One continuous list: pages are appended, and answers for a list already left are dropped. */
export function useMailList(account: string, scope: string, query: string, filter: MailFilter) {
    const [rev, setRev] = useState(0);
    const key = JSON.stringify([account, scope, query, filter, rev]);
    const [state, setState] = useState(() => blank(key));
    const current = state.key === key ? state : blank(key);
    const fetching = useRef('');
    const classic = scope === CLASSIC_FOLDER;

    const fetchPage = useCallback(
        async (from?: string | number) => {
            const page: MailPage = classic
                ? await api.mailInbox(account, Number(from ?? 0))
                : await api.mailList(account, scope, query, from as string | undefined, filter);
            return { page, next: page.cursor ?? page.nextOffset };
        },
        [account, classic, scope, query, filter],
    );
    const load = useCallback(
        async (from: ListState) => {
            if (fetching.current === from.key) return;
            fetching.current = from.key;
            setState({ ...from, loading: true, error: '' });
            // Rows may have changed meanwhile: the answer adds to what is shown now.
            const settle = (change: (old: ListState) => Partial<ListState>) =>
                setState((old) =>
                    old.key === from.key ? { ...old, loading: false, ...change(old) } : old,
                );
            try {
                const { page, next } = await fetchPage(from.next);
                settle((old) => ({ rows: appended(old.rows, page), next }));
            } catch (e) {
                settle(() => ({ error: ipcMessage(e) }));
            } finally {
                if (fetching.current === from.key) fetching.current = '';
            }
        },
        [fetchPage],
    );
    useEffect(() => {
        void Promise.resolve().then(() => load(blank(key)));
    }, [key, load]);

    /** Reads again as many pages as are shown, keeping the scroll position. */
    async function refresh() {
        let rows: MailSummary[] = [];
        let next: ListState['next'];
        do {
            // eslint-disable-next-line no-await-in-loop -- Each page needs the cursor of the last.
            const fetched = await fetchPage(next);
            rows = appended(rows, fetched.page);
            next = fetched.next;
        } while (next !== undefined && rows.length < current.rows.length);
        setState((old) => (old.key === current.key ? { ...old, rows, next } : old));
    }

    return {
        key,
        classic,
        rows: current.rows,
        loading: current.loading,
        error: current.error,
        hasMore: current.next !== undefined,
        rev,
        refresh,
        loadMore: () => {
            if (!current.loading && current.next !== undefined) void load(current);
        },
        reload: () => {
            setRev((value) => value + 1);
        },
        patch: (id: string, edit: MailEdit) => {
            setState((old) => ({ ...old, rows: applyEdit(old.rows, id, edit) }));
        },
    };
}
