import { useState } from 'react';

import { api } from './api';
import { ipcMessage } from './hooks';

export function Letter({
    account,
    email,
    ru,
    setDirty,
}: {
    account: string;
    email: string;
    ru: boolean;
    setDirty: (value: boolean) => void;
}) {
    const [subject, setSubject] = useState('');
    const [body, setBody] = useState('');
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    async function send() {
        setBusy(true);
        setMessage('');
        try {
            if (await api.queueLetter(account, { to: [email], cc: [], subject, body, undo: 20 })) {
                setDirty(false);
                setSubject('');
                setBody('');
                setMessage(
                    ru
                        ? 'Письмо в исходящих. Отменить можно в календаре.'
                        : 'Queued. Cancel from the calendar outbox.',
                );
            }
        } catch (e) {
            setMessage(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className='schedule-block'>
            <label>
                {ru ? 'Тема' : 'Subject'}
                <input
                    className='field'
                    maxLength={255}
                    value={subject}
                    disabled={busy}
                    onChange={(e) => {
                        setSubject(e.target.value);
                        setDirty(!!(e.target.value || body));
                    }}
                />
            </label>
            <label>
                {ru ? 'Текст письма' : 'Message'}
                <textarea
                    rows={4}
                    className='field'
                    value={body}
                    maxLength={20_000}
                    disabled={busy}
                    onChange={(e) => {
                        setBody(e.target.value);
                        setDirty(!!(e.target.value || subject));
                    }}
                />
            </label>
            <button
                className='btn compact'
                type='button'
                disabled={busy || !subject.trim() || !body.trim()}
                onClick={() => {
                    void send();
                }}
            >
                {ru ? 'Отправить…' : 'Send…'}
            </button>
            <div role='status'>{message}</div>
        </div>
    );
}
