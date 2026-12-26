import { useState } from 'react';

import { currentChanges } from '../shared/changeCenter';
import { describeChange } from '../shared/changes';
import { invitationGroups } from '../shared/invitationGroups';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n, useNow } from './hooks';
import { InvitationGroup } from './InvitationGroup';
import { SeriesConflicts } from './SeriesConflicts';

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
    const groups = invitationGroups(rows, (r) =>
        r.entry.kind === 'invited' ? r.event : undefined,
    );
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
            {groups.map((group) => (
                <InvitationGroup
                    key={group[0].entry.token}
                    first={group[0].event}
                    events={snap.events}
                    count={group.length}
                    lang={lang}
                >
                    {group.map(({ event, entry }) => {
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
                                {event.accountLabel && (
                                    <div className='hint'>{event.accountLabel}</div>
                                )}
                                <p style={{ whiteSpace: 'pre-line' }}>{note.body}</p>
                                {group.length === 1 &&
                                    event.isRecurring &&
                                    (entry.kind === 'moved' || entry.kind === 'invited') && (
                                        <SeriesConflicts
                                            event={event}
                                            events={snap.events}
                                            lang={lang}
                                            compact
                                        />
                                    )}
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
                </InvitationGroup>
            ))}
        </main>
    );
}
