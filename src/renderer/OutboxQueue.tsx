import { useEffect, useState } from 'react';

import { type OutboxItem } from '../shared/outbox';

import { api } from './api';
import { ipcMessage } from './hooks';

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

export function Queue({
    items,
    busy,
    ru,
    cancel,
    now,
}: {
    items: OutboxItem[];
    busy: boolean;
    ru: boolean;
    cancel: (item: OutboxItem) => Promise<void>;
    now: Date;
}) {
    if (!items.length) return null;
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
