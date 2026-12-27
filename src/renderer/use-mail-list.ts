import { useCallback, useEffect, useRef, useState } from 'react';

import { type MailEdit, type MailFilter, type MailPage, type MailSummary } from '../shared/mail';

import { api } from './api';
import { ipcMessage } from './hooks';
import { applyEdit } from './mail-rows';
import { useTurns } from './use-turns';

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

/** A fresh first page replaces the top of the list; the older rows loaded below it stay. */
function withTop(shown: ListState, page: MailPage, next: ListState['next']) {
    const known = new Set(shown.rows.map((row) => row.id));
    // Nothing in common: too much has arrived to know what lies between the two.
    if (next === undefined || page.messages.every((row) => !known.has(row.id)))
        return { rows: page.messages, next };
    const oldest = page.messages.at(-1)!.received;
    const below = shown.rows.filter((row) => row.received < oldest);
    return below.length
        ? { rows: appended(page.messages, { messages: below }), next: shown.next }
        : { rows: page.messages, next };
}

/** One continuous list: pages are appended, and answers for a list already left are dropped. */
export function useMailList(account: string, scope: string, query: string, filter: MailFilter) {
    const [rev, setRev] = useState(0);
    const key = JSON.stringify([account, scope, query, filter, rev]);
    const [state, setState] = useState(() => blank(key));
    const current = state.key === key ? state : blank(key);
    const fetching = useRef('');
    const inTurn = useTurns();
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
            await inTurn(async () => {
                // Another list was asked for meanwhile: this one is not needed any more.
                if (fetching.current !== from.key) return;
                try {
                    const { page, next } = await fetchPage(from.next);
                    settle((old) => ({ rows: appended(old.rows, page), next }));
                } catch (e) {
                    settle(() => ({ error: ipcMessage(e) }));
                } finally {
                    if (fetching.current === from.key) fetching.current = '';
                }
            });
        },
        [fetchPage, inTurn],
    );
    useEffect(() => {
        void Promise.resolve().then(() => load(blank(key)));
    }, [key, load]);

    const show = (change: (old: ListState) => Partial<ListState>) =>
        setState((old) => (old.key === current.key ? { ...old, ...change(old) } : old));

    /** Reads again as many pages as are shown, keeping the scroll position. */
    async function readShown() {
        let rows: MailSummary[] = [];
        let next: ListState['next'];
        do {
            // eslint-disable-next-line no-await-in-loop -- Each page needs the cursor of the last.
            const fetched = await fetchPage(next);
            rows = appended(rows, fetched.page);
            next = fetched.next;
        } while (next !== undefined && rows.length < current.rows.length);
        show(() => ({ rows, next }));
    }

    /** For news: new letters are on the first page, and one request is all it takes. */
    async function readTop() {
        const { page, next } = await fetchPage();
        show((old) => withTop(old, page, next));
    }

    return {
        key,
        classic,
        rows: current.rows,
        loading: current.loading,
        error: current.error,
        hasMore: current.next !== undefined,
        rev,
        refresh: () => inTurn(readShown),
        refreshTop: () => inTurn(readTop),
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
