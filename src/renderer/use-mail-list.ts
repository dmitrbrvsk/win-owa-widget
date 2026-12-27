import { useCallback, useEffect, useRef, useState } from 'react';

import { type MailEdit, type MailPage, type MailSummary } from '../shared/mail';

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
export function useMailList(account: string, scope: string, query: string) {
    const [rev, setRev] = useState(0);
    const key = JSON.stringify([account, scope, query, rev]);
    const [state, setState] = useState(() => blank(key));
    const current = state.key === key ? state : blank(key);
    const fetching = useRef('');

    const load = useCallback(
        async (from: ListState) => {
            if (fetching.current === from.key) return;
            fetching.current = from.key;
            setState({ ...from, loading: true, error: '' });
            const settle = (result: ListState) =>
                setState((old) => (old.key === from.key ? result : old));
            try {
                const page =
                    scope === CLASSIC_FOLDER
                        ? await api.mailInbox(account, Number(from.next ?? 0))
                        : await api.mailList(
                              account,
                              scope,
                              query,
                              from.next as string | undefined,
                          );
                settle({
                    key: from.key,
                    rows: appended(from.rows, page),
                    next: page.cursor ?? page.nextOffset,
                    loading: false,
                    error: '',
                });
            } catch (e) {
                settle({ ...from, loading: false, error: ipcMessage(e) });
            } finally {
                if (fetching.current === from.key) fetching.current = '';
            }
        },
        [account, scope, query],
    );
    useEffect(() => {
        void Promise.resolve().then(() => load(blank(key)));
    }, [key, load]);

    return {
        rows: current.rows,
        loading: current.loading,
        error: current.error,
        hasMore: current.next !== undefined,
        rev,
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
