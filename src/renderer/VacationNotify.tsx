import { type Dispatch, type SetStateAction, useState } from 'react';

import { readRecipients } from '../shared/outbox';

import { api } from './api';

type Run = (job: () => Promise<string | void>) => void;

export function Notify({
    to,
    setTo,
    source,
    first,
    last,
    text,
    ru,
    run,
    busy,
}: {
    to: string;
    setTo: Dispatch<SetStateAction<string>>;
    source: string;
    first: string;
    last: string;
    text: string;
    ru: boolean;
    run: Run;
    busy: boolean;
}) {
    const [scheduled, setScheduled] = useState(false);
    const send = async () => {
        const recipients = readRecipients(to);
        if (recipients.invalid.length || !recipients.addresses.length)
            throw new Error(ru ? 'Проверьте адреса' : 'Check addresses');
        const result = await api.queueLetter(source, {
            subject: ru ? 'Отпуск' : 'Out of office',
            body: text,
            to: recipients.addresses,
            cc: [],
            undo: 20,
        });
        if (result) {
            setTo((current) => (current === to ? '' : current));
            return ru ? 'Письмо в исходящих' : 'Queued in outbox';
        }
    };
    const auto = async () => {
        if (await api.scheduleVacationReply(source, { first, last, message: text }))
            setScheduled(true);
    };
    return (
        <div className='schedule-block'>
            <label>
                {ru
                    ? 'Уведомить коллег (почта через запятую)'
                    : 'Notify colleagues (comma-separated emails)'}
                <input className='field' value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <div className='schedule-line'>
                <button
                    type='button'
                    className='btn'
                    disabled={busy || !to.trim() || !text}
                    onClick={() => run(send)}
                >
                    {ru ? 'Отправить письмо…' : 'Send email…'}
                </button>
                <button
                    type='button'
                    className='btn'
                    disabled={busy || scheduled || !text}
                    onClick={() => run(auto)}
                >
                    {scheduled
                        ? ru
                            ? 'Автоответ настроен'
                            : 'Reply scheduled'
                        : ru
                          ? 'Автоответ внутри компании…'
                          : 'Internal automatic reply…'}
                </button>
            </div>
        </div>
    );
}
