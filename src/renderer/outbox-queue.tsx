import { useEffect, useState } from 'react';

import { type OutboxItem } from '../shared/outbox';

import { api } from './api';
import { ipcMessage, useNow } from './hooks';

export function useOutbox(account: string, busy: boolean) {
    const [items, setItems] = useState<OutboxItem[]>([]);
    const [readError, setReadError] = useState('');
    useEffect(() => {
        if (busy || !account) return;
        let alive = true;
        const refresh = async () => {
            try {
                const entries = await api.listLetters(account);
                if (alive) {
                    setItems(entries);
                    setReadError('');
                }
            } catch (e) {
                if (alive) setReadError(ipcMessage(e));
            }
        };
        void refresh();
        const timer = setInterval(() => {
            void refresh();
        }, 1000);
        return () => {
            alive = false;
            clearInterval(timer);
        };
    }, [account, busy]);
    return { items, setItems, readError };
}

export interface Draft {
    to: string;
    cc: string;
    subject: string;
    body: string;
}

export interface Kept {
    id: string;
    draft: Draft;
}

/** Letters taken out of the queue while another draft was being written. */
export function KeptLetters({
    letters,
    busy,
    ru,
    restore,
}: {
    letters: Kept[];
    busy: boolean;
    ru: boolean;
    restore: (letter: Kept) => void;
}) {
    if (!letters.length) return null;
    return (
        <section className='outbox-kept'>
            <h3>{ru ? 'Не отправлены' : 'Not sent'}</h3>
            <p className='hint'>
                {ru
                    ? 'Текст хранится, пока открыто это окно.'
                    : 'The text is kept while this window is open.'}
            </p>
            {letters.map((letter) => (
                <div key={letter.id} className='outbox-item'>
                    <div className='grow'>
                        <strong>{letter.draft.subject || (ru ? 'Без темы' : 'No subject')}</strong>
                        {letter.draft.to && ` · ${letter.draft.to}`}
                    </div>
                    <button
                        className='btn compact'
                        type='button'
                        disabled={busy}
                        onClick={() => restore(letter)}
                    >
                        {ru ? 'Вернуть в форму' : 'Edit'}
                    </button>
                </div>
            ))}
        </section>
    );
}

export function Queue({
    items,
    busy,
    ru,
    cancel,
}: {
    items: OutboxItem[];
    busy: boolean;
    ru: boolean;
    cancel: (item: OutboxItem) => Promise<void>;
}) {
    // Restart the clock at enqueue time instead of using a tick from before confirmation.
    const now = useNow(1000);
    return (
        <section>
            <h3>
                {ru ? 'Исходящие' : 'Outbox'} · {items.length}
            </h3>
            {items.map((item) => (
                <div key={item.id} className='outbox-item'>
                    <div className='grow'>
                        <strong>{item.subject}</strong> · {item.to.join(', ')}
                        <div className='sec'>{deliveryStatus(item, now, ru)}</div>
                    </div>
                    {item.status !== 'sending' && (
                        <button
                            className='btn compact'
                            type='button'
                            disabled={busy}
                            onClick={() => {
                                void cancel(item);
                            }}
                        >
                            {item.status === 'waiting'
                                ? ru
                                    ? 'Отменить'
                                    : 'Undo'
                                : ru
                                  ? 'Убрать'
                                  : 'Dismiss'}
                        </button>
                    )}
                </div>
            ))}
        </section>
    );
}

function deliveryStatus(item: OutboxItem, now: Date, ru: boolean) {
    if (item.status === 'failed') return ru ? 'Не отправлено' : 'Not sent';
    if (item.status === 'unknown')
        return ru
            ? 'Проверьте отправленные письма перед повтором'
            : 'Check Sent Items before retrying';
    if (item.status === 'sending') return ru ? 'Отправка…' : 'Sending…';
    const left = Math.ceil((item.due - now.getTime()) / 1000);
    if (left <= 0) return ru ? 'Ожидает отправки' : 'Waiting to send';
    if (left <= 60) return left + (ru ? ' сек.' : ' sec.');
    return new Date(item.due).toLocaleString(ru ? 'ru' : 'en-GB');
}
