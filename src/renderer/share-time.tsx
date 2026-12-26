import { useEffect, useState } from 'react';

import { shareRequest, shareTime } from '../shared/share-time';
import { type AvailabilityResult, type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';
import { ScheduleDialog } from './schedule-dialog';

const shareLabel = (ru: boolean) => (ru ? 'Поделиться временем' : 'Share availability');
export function ShareTime({ snap, ru }: { snap: Snapshot; ru: boolean }) {
    const [active, setActive] = useState(false);
    const [days, setDays] = useState(2);
    const [minutes, setMinutes] = useState(30);
    const [showWeekends, setWeekends] = useState(false);
    const [zone, setZone] = useState(() => new Intl.DateTimeFormat().resolvedOptions().timeZone);
    const [data, setData] = useState<{ value: AvailabilityResult; now: Date; days: number } | null>(
        null,
    );
    const [error, setError] = useState('');
    const [copied, setCopied] = useState('');
    const source = snap.selectedAccountId;
    const accounts = snap.accounts?.map((a) => a.id).join(',');
    useEffect(() => {
        if (!active) return;
        let alive = true;
        const load = async () => {
            try {
                const now = new Date();
                const value = await api.getAvailability(shareRequest(now, days), source);
                if (alive) setData({ value, now: new Date(), days });
            } catch (cause) {
                if (alive) setError(ipcMessage(cause));
            }
        };
        void load();
        return () => {
            alive = false;
        };
    }, [active, days, source, accounts]);
    const text =
        data?.days === days
            ? shareTime(data.value, { ...snap.settings, minutes, showWeekends, zone, ru }, data.now)
            : '';
    const label = shareLabel(ru);
    function reset() {
        setData(null);
        setCopied('');
        setError('');
    }
    return (
        <div>
            <button
                type='button'
                className='btn compact'
                onClick={() => {
                    reset();
                    setActive(true);
                }}
            >
                {label}
            </button>
            {active && (
                <ScheduleDialog title={label} close={() => setActive(false)}>
                    <p className='sec'>
                        {ru
                            ? 'Все аккаунты · рабочие часы компьютера · только свободные интервалы'
                            : 'All accounts · local work hours · free intervals only'}
                    </p>
                    <div className='schedule-line'>
                        <label>
                            {ru ? 'Период' : 'Period'}{' '}
                            <select
                                className='field'
                                value={days}
                                onChange={(e) => {
                                    reset();
                                    setDays(Number(e.target.value));
                                }}
                            >
                                {[1, 2, 5, 7].map((n) => (
                                    <option key={n} value={n}>
                                        {n} {ru ? 'дн.' : 'day(s)'}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            {ru ? 'От' : 'Minimum'}{' '}
                            <select
                                className='field'
                                value={minutes}
                                onChange={(e) => setMinutes(Number(e.target.value))}
                            >
                                {[30, 45, 60, 90, 120].map((n) => (
                                    <option key={n} value={n}>
                                        {n} {ru ? 'мин' : 'min'}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            <input
                                type='checkbox'
                                checked={showWeekends}
                                onChange={(e) => setWeekends(e.target.checked)}
                            />
                            {ru ? 'Выходные' : 'Weekends'}
                        </label>
                    </div>
                    <div className='schedule-line'>
                        <label>
                            {ru ? 'Часовой пояс' : 'Time zone'}
                            <select
                                className='field'
                                value={zone}
                                onChange={(e) => setZone(e.target.value)}
                            >
                                {[
                                    ...new Set([
                                        zone,
                                        'UTC',
                                        'Europe/Moscow',
                                        ...Intl.supportedValuesOf('timeZone'),
                                    ]),
                                ].map((z) => (
                                    <option key={z}>{z}</option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <p className='share-preview'>
                        {text ||
                            error ||
                            (data ? (ru ? 'Нет подтвержденных окон' : 'No confirmed times') : '…')}
                    </p>
                    <button
                        type='button'
                        className='btn primary'
                        disabled={!text}
                        onClick={async () => {
                            try {
                                await api.copyText(text);
                                setCopied(text);
                            } catch (cause) {
                                setError(ipcMessage(cause));
                            }
                        }}
                    >
                        {text && copied === text
                            ? ru
                                ? 'Скопировано'
                                : 'Copied'
                            : ru
                              ? 'Скопировать'
                              : 'Copy'}
                    </button>
                    {text && error && <p role='alert'>{error}</p>}
                </ScheduleDialog>
            )}
        </div>
    );
}
