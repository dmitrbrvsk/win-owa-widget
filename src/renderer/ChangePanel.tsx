import { useState } from 'react';

import { currentChanges } from '../shared/changeCenter';
import { describeChange } from '../shared/changes';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n, useNow } from './hooks';

export function ChangePanel({ snap }: { snap: Snapshot }) {
    const { lang } = useI18n(snap);
    const ru = lang === 'ru';
    const now = useNow();
    const [error, setError] = useState('');
    const rows = currentChanges(snap.calendarChanges ?? [], snap.events, now);
    const run = (action: Promise<void>) => {
        setError('');
        void action.catch((e) => setError(ipcMessage(e)));
    };
    return (
        <main className='settings scroll'>
            <h1>{ru ? 'Изменения календаря' : 'Calendar changes'}</h1>
            {error && (
                <div className='msg bad' role='alert'>
                    {error}
                </div>
            )}
            {rows.length === 0 ? (
                <p role='status'>{ru ? 'Нет новых изменений' : 'No new changes'}</p>
            ) : (
                <button
                    type='button'
                    className='btn compact'
                    onClick={() => run(api.dismissChanges(rows.map((r) => r.entry.token)))}
                >
                    {ru ? 'Скрыть все' : 'Dismiss all'}
                </button>
            )}
            {rows.map(({ event, entry }) => {
                const note = describeChange(
                    { ...entry, event, was: entry.before && { ...event, ...entry.before } },
                    now,
                    lang,
                );
                return (
                    <section
                        className='card'
                        key={entry.token}
                        style={{ marginTop: 10, padding: 12, overflowWrap: 'anywhere' }}
                    >
                        <strong>{note.title}</strong>
                        {event.accountLabel && <div className='hint'>{event.accountLabel}</div>}
                        <p style={{ whiteSpace: 'pre-line' }}>{note.body}</p>
                        <div className='schedule-line'>
                            <button
                                className='btn primary compact'
                                type='button'
                                onClick={() => run(api.openCalendar({ eventId: event.id }))}
                            >
                                {ru ? 'Открыть встречу' : 'Open meeting'}
                            </button>
                            <button
                                className='btn compact'
                                type='button'
                                onClick={() => run(api.dismissChanges([entry.token]))}
                            >
                                {ru ? 'Скрыть' : 'Dismiss'}
                            </button>
                        </div>
                    </section>
                );
            })}
        </main>
    );
}
