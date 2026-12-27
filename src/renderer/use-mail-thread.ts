import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';

import { MAIL_STALE, type MailEdit, type MailThreadView } from '../shared/mail';

import { api } from './api';
import { ipcMessage } from './hooks';
import { applyToThread } from './mail-rows';
import { useTurns } from './use-turns';

const READ_AFTER_MS = 1000;

/** The main process forgets what it listed after a while: list it again and repeat once. */
export async function retryStale<T>(run: () => Promise<T>, revive: () => Promise<unknown>) {
    try {
        return await run();
    } catch (e) {
        if (ipcMessage(e) !== MAIL_STALE) throw e;
        await revive();
        return run();
    }
}

export function useMailThread(
    account: string,
    id: string,
    list: { key: string; classic: boolean; refresh: () => Promise<void> },
) {
    const [attempt, setAttempt] = useState(0);
    const key = JSON.stringify([list.key, id, attempt]);
    const [state, setState] = useState<{ key: string; thread?: MailThreadView; error: string }>({
        key: '',
        error: '',
    });
    const current = state.key === key ? state : undefined;
    const { classic } = list;
    const read = useCallback(
        async (): Promise<MailThreadView> =>
            classic
                ? { messages: [await api.mailMessage(account, id)] }
                : api.mailThread(account, id),
        [account, id, classic],
    );
    const refresh = useEffectEvent(() => list.refresh());
    const inTurn = useTurns();
    useEffect(() => {
        if (!id) return;
        let alive = true;
        // One read at a time: what is passed over before its turn is never asked for.
        void inTurn(async () => {
            if (!alive) return;
            try {
                const thread = await retryStale(read, async () => refresh());
                if (alive) setState({ key, thread, error: '' });
            } catch (e) {
                if (alive) setState({ key, error: ipcMessage(e) });
            }
        });
        return () => {
            alive = false;
        };
    }, [key, id, read, inTurn]);

    return {
        key,
        thread: current?.thread,
        error: current?.error ?? '',
        read,
        retry: () => setAttempt((value) => value + 1),
        /** Shows a confirmed change without reading the conversation again. */
        patch: (ids: string[], edit: MailEdit) => {
            setState((old) =>
                old.key === key && old.thread
                    ? {
                          ...old,
                          thread: {
                              ...old.thread,
                              messages: applyToThread(old.thread.messages, ids, edit),
                          },
                      }
                    : old,
            );
        },
    };
}

/** Marks a conversation read once it has stayed open. Returns how to call that off. */
export function useReadOnOpen(
    account: string,
    opened: { key: string; thread?: MailThreadView },
    enabled: boolean,
    onRead: (ids: string[]) => void,
) {
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const arrived = opened.thread ? opened.key : '';
    const mark = useEffectEvent(() => {
        const ids = opened.thread?.messages
            .filter((message) => !message.isRead && !message.isDraft)
            .map((message) => message.id);
        if (!ids?.length) return;
        // Quiet on purpose: a failed mark leaves the conversation unread, which is visible.
        void api.mailSeen(account, ids).then(
            () => onRead(ids),
            () => {},
        );
    });
    useEffect(() => {
        if (!enabled || !arrived) return;
        timer.current = setTimeout(() => mark(), READ_AFTER_MS);
        return () => clearTimeout(timer.current);
    }, [arrived, enabled]);
    return () => clearTimeout(timer.current);
}
