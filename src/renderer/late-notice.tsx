import { useState } from 'react';

import { canWarnOrganizer } from '../shared/call-alerts';
import { type CalendarEvent } from '../shared/types';

import { api } from './api';
import { ipcMessage, useNow } from './hooks';

export function LateNotice({ event, ru }: { event: CalendarEvent; ru: boolean }) {
    const [minutes, setMinutes] = useState<5 | 10 | 15>(5);
    const [busy, setBusy] = useState(false);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState('');
    const now = useNow(15_000);
    if (!canWarnOrganizer(event, now.getTime())) return null;
    async function warn() {
        setBusy(true);
        setError('');
        try {
            setSent(await api.warnOrganizer(event.id, minutes));
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    if (sent)
        return (
            <span className='hint' role='status'>
                {ru ? 'Организатор предупрежден' : 'Organizer notified'}
            </span>
        );
    return (
        <div className='late-notice'>
            <div className='row' style={{ gap: 4 }}>
                <button
                    type='button'
                    disabled={busy}
                    className='btn compact'
                    onClick={() => {
                        void warn();
                    }}
                >
                    {ru ? 'Я опоздаю' : 'Running late'}
                </button>
                <select
                    className='field'
                    style={{ width: 'auto' }}
                    disabled={busy}
                    aria-label={ru ? 'На сколько минут' : 'Minutes late'}
                    value={minutes}
                    onChange={(e) => setMinutes(Number(e.target.value) as 5 | 10 | 15)}
                >
                    {[5, 10, 15].map((n) => (
                        <option key={n} value={n}>
                            {n} {ru ? 'мин' : 'min'}
                        </option>
                    ))}
                </select>
            </div>
            {error && <span role='alert'>{error}</span>}
        </div>
    );
}
