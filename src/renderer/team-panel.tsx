import { useState } from 'react';

import { hm, localDateText } from '../shared/format';
import { shareRequest } from '../shared/share-time';
import { teamStatus } from '../shared/team-availability';
import { type Snapshot } from '../shared/types';

import { useI18n, useNow } from './hooks';
import { ScheduleDialog } from './schedule-dialog';
import { useTeam } from './use-team';
import { WatchPanel } from './watch-panel';

interface TeamProps {
    snap: Snapshot;
    emails: string[];
    pick: (emails: string[]) => void;
}

function TeamList({ snap, emails, pick }: TeamProps) {
    const { lang, t } = useI18n(snap);
    const ru = lang === 'ru';
    const { workdayStartHour: from, workdayEndHour: until } = snap.settings;
    const now = useNow(30_000);
    const { result, error, refresh, loading } = useTeam(snap.selectedAccountId, emails);
    const [selected, setSelected] = useState(emails);
    const rows = result ? teamStatus(result.value, emails, now, from, until) : [];
    function nextLabel(next?: number, end?: number) {
        if (!next || !end) return '—';
        const start =
            next === now.getTime()
                ? ru
                    ? 'Сейчас'
                    : 'Now'
                : `${localDateText(new Date(next), lang, 'dayMonthShort')} ${hm(
                      new Date(next),
                      lang,
                  )}`;
        return `${start} – ${hm(new Date(end), lang)}`;
    }
    return (
        <div>
            <div className='schedule-line'>
                <span className='hint grow'>
                    {ru
                        ? 'По календарю · шаг 30 мин · обновление каждые 2 мин'
                        : 'Calendar only · 30 min slots · updates every 2 min'}
                </span>
                <button type='button' className='btn compact' disabled={loading} onClick={refresh}>
                    {t.refresh}
                </button>
            </div>
            {error && (
                <p role='alert' className='msg bad'>
                    {error}
                </p>
            )}
            {!result && !error && <p>{t.loading}</p>}
            {result && (
                <div className='team-scroll'>
                    <div className='team-member hint'>
                        <span>{hm(result.updated, lang)}</span>
                        <span>{ru ? 'Сейчас' : 'Now'}</span>
                        <span>{ru ? 'Свободное время' : 'Next free time'}</span>
                    </div>
                    {rows.map((row) => (
                        <label key={row.email} className='team-member'>
                            <span className='nowrap' title={row.email}>
                                <input
                                    type='checkbox'
                                    checked={selected.includes(row.email)}
                                    onChange={(e) =>
                                        setSelected(
                                            e.target.checked
                                                ? [...selected, row.email]
                                                : selected.filter((s) => s !== row.email),
                                        )
                                    }
                                />{' '}
                                {row.email}
                            </span>
                            <span className={`team-${row.status}`}>
                                {t.availStatus[row.status]}
                            </span>
                            <span className='tnum'>{nextLabel(row.next, row.end)}</span>
                        </label>
                    ))}
                </div>
            )}
            <div className='schedule-line schedule-block'>
                <button
                    type='button'
                    className='btn compact'
                    onClick={() => setSelected(selected.length ? [] : emails)}
                >
                    {selected.length ? (ru ? 'Снять все' : 'Clear') : ru ? 'Выбрать всех' : 'All'}
                </button>
                <button
                    type='button'
                    className='btn primary'
                    disabled={!selected.length}
                    onClick={() => pick(selected)}
                >
                    {ru ? 'Общие 30 мин' : 'Find 30 min'} · {selected.length}
                </button>
                <WatchPanel
                    ru={ru}
                    source={snap.selectedAccountId}
                    pending={false}
                    input={{
                        ...shareRequest(now, 7),
                        emails: selected,
                        minutes: 30,
                        from,
                        until,
                        weekends: false,
                        buffer: 0,
                        skipLunch: true,
                    }}
                />
            </div>
        </div>
    );
}
export function TeamPanel({ snap, emails, pick }: TeamProps) {
    const { lang } = useI18n(snap);
    const ru = lang === 'ru';
    const [open, setOpen] = useState(false);
    const { groups } = snap.participantGroups;
    const [id, setId] = useState('');
    const team = groups.find((g) => g.id === id)?.emails ?? emails;
    const label = ru ? 'Моя команда' : 'My team';
    return (
        <div>
            <button
                type='button'
                className='btn compact'
                onClick={() => {
                    setId(emails.length ? '' : (groups[0]?.id ?? ''));
                    setOpen(true);
                }}
            >
                {label}
            </button>
            {open && (
                <ScheduleDialog title={label} close={() => setOpen(false)}>
                    <p>
                        <select
                            className='field'
                            aria-label={label}
                            value={id}
                            onChange={(e) => setId(e.target.value)}
                        >
                            <option value=''>
                                {ru ? 'Выбранные участники' : 'Current selection'}
                            </option>
                            {groups.map((g) => (
                                <option key={g.id} value={g.id}>
                                    {g.name}
                                </option>
                            ))}
                        </select>
                    </p>
                    {team.length ? (
                        <TeamList
                            key={team.join(',')}
                            snap={snap}
                            emails={team}
                            pick={(list) => {
                                setOpen(false);
                                pick(list);
                            }}
                        />
                    ) : (
                        <p>
                            {ru
                                ? 'Добавьте людей в подборе времени или сохраните группу.'
                                : 'Add people in the time finder or save a group.'}
                        </p>
                    )}
                </ScheduleDialog>
            )}
        </div>
    );
}
