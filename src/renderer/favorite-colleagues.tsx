import { useState } from 'react';

import { MAX_PEOPLE } from '../shared/availability-slots';
import { type Colleague } from '../shared/colleagues';
import { sameDay } from '../shared/events';
import { hm, shortDay } from '../shared/format';
import { teamStatus } from '../shared/team-availability';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ColleagueCard } from './colleague-card';
import { ColleagueEditor } from './colleague-editor';
import { ipcMessage, useI18n, useNow } from './hooks';
import { Icon } from './icons';
import { useTeam } from './use-team';

function ColleagueList({ snap }: { snap: Snapshot }) {
    const [editing, setEditing] = useState<string>();
    const list = snap.extraPreferences?.colleagues ?? [];
    const person = list.find((p) => p.email === editing);
    if (person || editing === '' || !list.length)
        return (
            <ColleagueEditor
                key={person?.email}
                snap={snap}
                person={person}
                close={() => setEditing(undefined)}
            />
        );
    return <AvailabilityList snap={snap} list={list} edit={setEditing} />;
}

function AvailabilityList({
    snap,
    list,
    edit,
}: {
    snap: Snapshot;
    list: Colleague[];
    edit: (email: string) => void;
}) {
    const { lang, t } = useI18n(snap);
    const ru = lang === 'ru';
    const now = useNow(30_000);
    const emails = list.map((p) => p.email);
    const { result, error, refresh, loading } = useTeam(snap.selectedAccountId, emails);
    const [selected, setSelected] = useState('');
    const person = list.find((p) => p.email === selected);
    const [roomError, setRoomError] = useState('');
    const { workdayStartHour, workdayEndHour } = snap.settings;
    const rows = result
        ? teamStatus(result.value, emails, now, workdayStartHour, workdayEndHour)
        : [];
    const refreshLabel = ru ? 'Обновить занятость' : 'Refresh availability';
    function open(p: Colleague) {
        if (!p.room) return;
        setRoomError('');
        void api
            .openColleagueRoom(snap.participantGroups.account, p.email, p.room)
            .catch((cause) => setRoomError(ipcMessage(cause)));
    }
    return (
        <div className='colleague-list'>
            <div className='schedule-line'>
                <span className='hint grow'>
                    {ru ? 'По календарю · шаг 30 мин' : 'Calendar · 30 min slots'}
                    {result ? ` · ${hm(result.updated, lang)}` : ''}
                </span>
                <button
                    type='button'
                    className='icon-btn small'
                    title={refreshLabel}
                    aria-label={refreshLabel}
                    disabled={loading}
                    onClick={refresh}
                >
                    <Icon name='refresh' size={14} />
                </button>
            </div>
            {error && (
                <div role='alert' className='msg bad'>
                    {error}
                </div>
            )}
            {roomError && (
                <div role='alert' className='msg bad'>
                    {roomError}
                </div>
            )}
            {list.map((p, i) => {
                const row = rows[i];
                const next = row?.next ? new Date(row.next) : undefined;
                const freeLabel = ru ? 'Свободно ' : 'Free ';
                const slotLabel = ru ? 'Ближайшее окно ' : 'Next slot ';
                const name = p.name || p.email;
                const roomLabel = (ru ? 'Открыть комнату — ' : 'Open room for ') + name;
                const editLabel = (ru ? 'Изменить ' : 'Edit ') + p.email;
                return (
                    <div key={p.email} className='colleague-row'>
                        <div className='grow' style={{ minWidth: 0 }}>
                            <button
                                type='button'
                                className='nowrap colleague-name'
                                title={p.email}
                                onClick={() => setSelected(p.email)}
                            >
                                {name}
                            </button>
                            <div className='hint'>
                                {row ? (
                                    <span className={`team-${row.status}`}>
                                        {t.availStatus[row.status]}
                                    </span>
                                ) : error ? (
                                    t.availStatus.nodata
                                ) : (
                                    t.loading
                                )}
                                {next && row.end && (
                                    <span className='tnum'>
                                        {' '}
                                        ·{' '}
                                        {row.next !== now.getTime() &&
                                            (row.status === 'free' ? slotLabel : freeLabel)}
                                        {sameDay(next, now) ? '' : `${shortDay(next, lang)} `}
                                        {hm(next, lang)}–{hm(new Date(row.end), lang)}
                                    </span>
                                )}
                            </div>
                        </div>
                        {p.room && (
                            <button
                                type='button'
                                className='icon-btn'
                                title={`${roomLabel} · ${new URL(p.room).host}`}
                                aria-label={roomLabel}
                                onClick={() => open(p)}
                            >
                                <Icon name='video' size={16} />
                            </button>
                        )}
                        <button
                            type='button'
                            className='icon-btn'
                            title={editLabel}
                            aria-label={editLabel}
                            onClick={() => edit(p.email)}
                        >
                            <Icon name='pencil' size={14} />
                        </button>
                    </div>
                );
            })}
            {person && (
                <ColleagueCard
                    key={person.email}
                    p={person}
                    snap={snap}
                    now={now}
                    availability={result}
                    status={t.availStatus[rows[list.indexOf(person)]?.status ?? 'nodata']}
                    close={() => setSelected('')}
                />
            )}
            {list.length < MAX_PEOPLE && (
                <button type='button' className='btn compact' onClick={() => edit('')}>
                    {ru ? 'Добавить коллегу' : 'Add colleague'}
                </button>
            )}
        </div>
    );
}

export function FavoriteColleagues({ snap }: { snap: Snapshot }) {
    const [open, setOpen] = useState(false);
    const ru = useI18n(snap).lang === 'ru';
    const count = snap.extraPreferences?.colleagues?.length;
    const label = ru ? 'Избранные коллеги' : 'Favorite colleagues';
    return (
        <div className='invites'>
            <button
                type='button'
                className='invites-head'
                aria-label={label}
                title={label}
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                <Icon name='people' size={16} color='var(--accent)' />
                <span className={open ? 'grow' : 'sr-only'}>{label}</span>
                {!!count && <span className='sec tnum'>{count}</span>}
                <Icon name={open ? 'chevU' : 'chevD'} size={14} />
            </button>
            {open && <ColleagueList snap={snap} />}
        </div>
    );
}
