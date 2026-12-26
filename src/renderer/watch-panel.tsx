import * as React from 'react';
import { useEffect, useState } from 'react';

import { type WatchAction, type WatchInput, type WatchRow } from '../shared/slot-watch';

import { api } from './api';
import { ipcMessage } from './hooks';
import { ScheduleDialog } from './schedule-dialog';

interface Props {
    source?: string;
    input: WatchInput;
    ru: boolean;
    pending: boolean;
}
export function WatchPanel({ source, input, ru, pending }: Props) {
    const [active, setActive] = useState(false);
    const [list, setList] = useState<WatchRow[]>([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [hours, setHours] = useState({ from: input.from, until: input.until });
    const label = ru ? 'Поймать окно' : 'Watch for a slot';
    const date = (at: number) =>
        new Date(at).toLocaleString(ru ? 'ru-RU' : 'en-GB', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    useEffect(() => {
        let alive = true;
        async function refresh() {
            try {
                const rows = await api.watchSlots({ kind: 'list' }, source);
                if (alive) setList(rows);
            } catch (cause) {
                if (alive) setError(ipcMessage(cause));
            }
        }
        void refresh();
        const timer = setInterval(
            () => {
                void refresh();
            },
            active ? 5000 : 30_000,
        );
        return () => {
            alive = false;
            clearInterval(timer);
        };
    }, [source, active]);
    async function run(action: WatchAction) {
        setBusy(true);
        setError('');
        try {
            setList(await api.watchSlots(action, source));
        } catch (cause) {
            setError(ipcMessage(cause));
        } finally {
            setBusy(false);
        }
    }
    return (
        <React.Fragment>
            <button type='button' className='btn compact' onClick={() => setActive(true)}>
                {label}
                {list.length ? ` · ${list.length}` : ''}
            </button>
            {active && (
                <ScheduleDialog title={label} close={() => setActive(false)}>
                    <p className='sec'>
                        {ru
                            ? 'Ищу до конца указанного периода каждые 5 минут, пока приложение запущено. Все участники должны быть свободны. Для уведомлений включите профиль «Рабочий» и оповещения об изменениях.'
                            : 'Checks every 5 minutes through the selected period while the app runs. Everyone must be free. Alerts require the Work profile and change notifications.'}
                    </p>
                    <p>
                        {date(Date.parse(input.start))} – {date(Date.parse(input.end) - 60_000)} ·{' '}
                        {input.minutes} {ru ? 'мин' : 'min'}
                    </p>
                    <div className='schedule-line'>
                        {(['from', 'until'] as const).map((field) => (
                            <label key={field}>
                                {ru ? (field === 'from' ? 'С' : 'До') : field}
                                <input
                                    type='number'
                                    className='field schedule-limit'
                                    min={0}
                                    max={24}
                                    value={Number.isNaN(hours[field]) ? '' : hours[field]}
                                    onChange={(e) =>
                                        setHours({ ...hours, [field]: e.target.valueAsNumber })
                                    }
                                />
                            </label>
                        ))}
                        <button
                            type='button'
                            className='btn primary'
                            disabled={busy || pending || !input.emails.length}
                            onClick={() => {
                                void run({ kind: 'start', input: { ...input, ...hours } });
                            }}
                        >
                            {ru ? 'Начать поиск' : 'Start watching'}
                        </button>
                    </div>
                    <p className='hint'>
                        {input.emails.join(', ') ||
                            (ru
                                ? 'Сначала добавьте участников в подборе времени.'
                                : 'Add people in the time finder first.')}
                    </p>
                    {error && (
                        <p role='alert' className='msg bad'>
                            {error}
                        </p>
                    )}
                    {list.map((row) => (
                        <div key={row.id} className='schedule-block'>
                            <strong>
                                {row.found
                                    ? date(row.found)
                                    : ru
                                      ? `Поиск до ${date(Date.parse(row.end) - 60_000)}`
                                      : `Searching until ${date(Date.parse(row.end) - 60_000)}`}{' '}
                                · {row.minutes} {ru ? 'мин' : 'min'}
                            </strong>
                            <p className='sec'>{row.emails.join(', ')}</p>
                            {row.failed && (
                                <p>
                                    {ru
                                        ? 'Не удалось проверить. Повтор через 5 минут.'
                                        : 'Check failed. Retrying in 5 minutes.'}
                                </p>
                            )}
                            <div className='schedule-line'>
                                {row.found && (
                                    <React.Fragment>
                                        <button
                                            type='button'
                                            className='btn primary'
                                            disabled={busy}
                                            onClick={() => {
                                                void run({
                                                    kind: 'draft',
                                                    id: row.id,
                                                    offered: row.found,
                                                });
                                            }}
                                        >
                                            {ru ? 'Создать встречу' : 'Create meeting'}
                                        </button>
                                        <button
                                            type='button'
                                            className='btn'
                                            disabled={busy}
                                            onClick={() => {
                                                void run({
                                                    kind: 'skip',
                                                    id: row.id,
                                                    offered: row.found,
                                                });
                                            }}
                                        >
                                            {ru ? 'Пропустить' : 'Skip'}
                                        </button>
                                    </React.Fragment>
                                )}
                                <button
                                    type='button'
                                    className='btn'
                                    disabled={busy}
                                    onClick={() => {
                                        void run({ kind: 'stop', id: row.id });
                                    }}
                                >
                                    {ru ? 'Остановить' : 'Stop'}
                                </button>
                            </div>
                        </div>
                    ))}
                </ScheduleDialog>
            )}
        </React.Fragment>
    );
}
