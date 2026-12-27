import * as React from 'react';
import { useMemo, useState } from 'react';

import { currentChanges } from '../shared/change-center';
import { describeChange } from '../shared/changes';
import { invitationGroups, seriesKey } from '../shared/invitation-groups';
import { invitationIndex } from '../shared/invitation-index';
import { meetingPage } from '../shared/meeting-pages';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n, useNow } from './hooks';
import { InvitationGroup } from './invitation-group';
import { SeriesCount } from './series-conflicts';

export function ChangePanel({ snap }: { snap: Snapshot }) {
    const { lang } = useI18n(snap);
    const ru = lang === 'ru';
    const now = useNow();
    const [error, setError] = useState('');
    const [pages, setPages] = useState(new Map<string, number>());
    const index = useMemo(() => invitationIndex(snap.events), [snap.events]);
    const rows = currentChanges(snap.calendarChanges ?? [], snap.events, now);
    const hidden = snap.hiddenCalendarChanges ?? 0;
    const dismissLabel = ru ? 'Скрыть все' : 'Dismiss all';
    const pageLabel = ru ? 'Скрыть показанные' : 'Dismiss displayed';
    const run = (action: Promise<void>) => {
        setError('');
        void action.catch((e) => setError(ipcMessage(e)));
    };
    const groups = invitationGroups(rows, (r) =>
        r.entry.kind === 'invited' ? r.event : undefined,
    ).map((group) => {
        const { event, entry } = group[0];
        const key = (entry.kind === 'invited' && seriesKey(event)) || String(entry.token);
        const page = group.length === 1 ? 0 : pages.get(key);
        const visible = page === undefined ? null : meetingPage(group, page);
        const setPage = (value: number | null) =>
            setPages((prev) => {
                const next = new Map(prev);
                if (value === null) next.delete(key);
                else next.set(key, value);
                return next;
            });
        return { key, group, visible, setPage };
    });
    // The same pages feed both rendering and dismissal. A closed series has no displayed dates.
    const tokens = groups.flatMap(({ visible }) => visible?.items.map((r) => r.entry.token) ?? []);
    return (
        <main className='settings scroll'>
            <h1>{ru ? 'Изменения календаря' : 'Calendar changes'}</h1>
            {error && (
                <div className='msg bad' role='alert'>
                    {error}
                </div>
            )}
            {hidden > 0 && rows.length > 0 && (
                <p role='status'>
                    {ru
                        ? `Ещё ${hidden}. Они появятся, когда вы скроете показанные изменения.`
                        : `${hidden} more. Dismiss displayed changes to see the rest.`}
                </p>
            )}
            {rows.length === 0 ? (
                <React.Fragment>
                    <p role='status'>
                        {hidden
                            ? ru
                                ? 'Обновляем список изменений…'
                                : 'Refreshing changes…'
                            : ru
                              ? 'Нет новых изменений'
                              : 'No new changes'}
                    </p>
                    <p className='hint'>
                        {ru
                            ? 'Здесь появятся новые приглашения и встречи, которые перенесли или отменили.'
                            : 'New invitations and meetings that were moved or cancelled will appear here.'}
                    </p>
                </React.Fragment>
            ) : (
                <button
                    type='button'
                    className='btn compact'
                    disabled={!tokens.length}
                    onClick={() => run(api.dismissChanges(tokens))}
                >
                    {hidden || tokens.length < rows.length ? pageLabel : dismissLabel}
                </button>
            )}
            {groups.map(({ group, key, visible, setPage }) => (
                <InvitationGroup
                    key={key}
                    navigation={{ visible, setPage }}
                    first={group[0].event}
                    index={index}
                    now={now}
                    items={group}
                    lang={lang}
                >
                    {({ event, entry }) => {
                        const summary =
                            group.length === 1 &&
                            (entry.kind === 'moved' || entry.kind === 'invited')
                                ? index.summary(event, now)
                                : undefined;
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
                                {summary && <SeriesCount lang={lang} {...summary} />}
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
                    }}
                </InvitationGroup>
            ))}
        </main>
    );
}
