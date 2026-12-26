import { useState } from 'react';

import { type StatsPeriod } from '../shared/stats';
import { type TeamStats } from '../shared/team-stats';

import { api } from './api';
import { ipcMessage } from './hooks';

export function TeamHours({
    source,
    period,
    ru,
}: {
    source?: string;
    period: StatsPeriod;
    ru: boolean;
}) {
    const [stats, setStats] = useState<TeamStats>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    async function calculate() {
        setBusy(true);
        setError('');
        setStats(undefined);
        try {
            setStats(
                await api.getTeamStats(
                    {
                        start: new Date(period.start).toISOString(),
                        end: new Date(period.end).toISOString(),
                    },
                    source,
                ),
            );
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <section className='st-card'>
            <h2>{ru ? 'Время команды на моих встречах' : 'Team time in meetings I organize'}</h2>
            <p className='hint'>
                {ru
                    ? 'Плановая длительность × число участников, включая вас. Отказы и личные события исключены. Запрос списков участников для 100 встреч максимум.'
                    : 'Scheduled duration × participants, including you. Excludes declines and personal appointments. Fetches attendee lists for up to 100 events.'}
            </p>
            <button
                type='button'
                className='btn compact'
                disabled={busy}
                onClick={() => {
                    void calculate();
                }}
            >
                {busy
                    ? ru
                        ? 'Считаю…'
                        : 'Calculating…'
                    : ru
                      ? 'Рассчитать человеко-часы'
                      : 'Calculate person-hours'}
            </button>
            {stats && (
                <div role='status'>
                    {(stats.checked > 0 || !stats.total) && (
                        <strong>
                            {stats.hours.toLocaleString(ru ? 'ru' : 'en', {
                                maximumFractionDigits: 2,
                            })}{' '}
                            {ru ? 'чел.-ч · встреч' : 'person-hours · meetings'} {stats.meetings}
                        </strong>
                    )}
                    {stats.checked < stats.total && (
                        <p>
                            {ru ? 'Неполные данные. Проверено ' : 'Incomplete data. Checked '}
                            {stats.checked}/{stats.total}
                        </p>
                    )}
                </div>
            )}
            {error && <div role='alert'>{error}</div>}
        </section>
    );
}
