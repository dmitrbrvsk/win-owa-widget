import { useCallback, useEffect, useRef, useState } from 'react';

import { type Dict } from '../shared/i18n';

import { Icon } from './icons';

/** `done` confirms what the person just did and leaves by itself; anything else waits to be read. */
export type ShowToast = (message: string, tone?: 'done') => void;

export function useToast() {
    const [message, setMessage] = useState('');
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const toast = useCallback<ShowToast>((next, tone) => {
        clearTimeout(timer.current);
        setMessage(next);
        if (tone === 'done') timer.current = setTimeout(() => setMessage(''), 2200);
    }, []);
    useEffect(() => () => clearTimeout(timer.current), []);
    return { message, toast };
}

export function Toast({ message, toast, t }: { message: string; toast: ShowToast; t: Dict }) {
    if (!message) return null;
    return (
        <div className='toast' role='status'>
            <span>{message}</span>
            <button
                type='button'
                className='toast-close'
                aria-label={t.dismiss}
                title={t.dismiss}
                onClick={() => toast('')}
            >
                <Icon name='x' size={12} />
            </button>
        </div>
    );
}
