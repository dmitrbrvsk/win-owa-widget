import { useEffect, useRef, useState } from 'react';

import { weeklyFocusSlots } from '../shared/calendarPlanning';
import { conflictsInRange } from '../shared/conflicts';
import { type Span } from '../shared/freeTime';
import { overviewDays } from '../shared/productivity';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import { AccountPicker } from './AccountControls';
import { api } from './api';
import { ipcMessage, useI18n } from './hooks';

const calendarLocale = (lang: string) => (lang === 'ru' ? 'ru-RU' : 'en-GB');

export function WeeklyFocus({
    snap,
    day,
    now,
    onClose,
    onReplace,
}: {
    snap: Snapshot;
    day: Date;
    now: Date;
    onClose: () => void;
    onReplace: (event: CalendarEvent, slot: Span) => void;
}) {
    const { lang } = useI18n(snap);
    const ru = lang === 'ru';
    const dialog = useRef<HTMLDialogElement>(null);
    const [minutes, setMinutes] = useState(snap.extraPreferences?.focusMinutes ?? 90);
    const [count, setCount] = useState(snap.extraPreferences?.focusCount ?? 4);
    const [slots, setSlots] = useState<Span[]>([]);
    const [excluded, setExcluded] = useState<Span[]>([]);
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [busy, setBusy] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [message, setMessage] = useState('');
    const lock = useRef(false);
    const week = overviewDays(day, 'week');
    const endOfWeek = new Date(week[6]);
    endOfWeek.setDate(endOfWeek.getDate() + 1);
    const existing = snap.events.filter(
        (event) =>
            event.isOrganizer &&
            event.title === 'Focus Time' &&
            !event.isCancelled &&
            event.responseType !== 'declined' &&
            Date.parse(event.start) >= week[0].getTime() &&
            Date.parse(event.start) < endOfWeek.getTime(),
    );
    const conflicted = existing.filter(
        (event) =>
            conflictsInRange(new Date(event.start), new Date(event.end), snap.events, event.id)
                .length > 0,
    );
    useEffect(() => {
        dialog.current?.showModal();
    }, []);
    const generate = () => {
        const blocked: CalendarEvent[] = excluded.map((span, i) => ({
            id: `reserved-${i}`,
            title: '',
            start: new Date(span.start).toISOString(),
            end: new Date(span.end).toISOString(),
            isAllDay: false,
            isCancelled: false,
            isRecurring: false,
            isOrganizer: true,
            responseType: 'organizer',
            platform: 'generic',
            categories: [],
        }));
        const remaining = Math.max(0, count - existing.length);
        const next = remaining
            ? weeklyFocusSlots(
                  { ...snap, events: [...snap.events, ...blocked] },
                  day,
                  new Date(),
                  minutes,
                  remaining,
              )
            : [];
        setSlots(next);
        setSelected(new Set(next.map((slot) => slot.start)));
        setSubmitted(false);
        setMessage(
            remaining === 0
                ? ru
                    ? 'Цель на неделю уже выполнена.'
                    : 'The weekly goal is already met.'
                : next.length < remaining
                  ? ru
                      ? 'Свободных окон меньше цели. Проверьте синхронизацию всех календарей или уменьшите длительность.'
                      : 'Fewer gaps than requested. Check all calendars are synced or reduce duration.'
                  : '',
        );
        void api
            .saveExtraPreferences(snap.participantGroups.account, {
                focusMinutes: minutes,
                focusCount: count,
            })
            .catch((error) => setMessage(ipcMessage(error)));
    };
    const reserve = async () => {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        const chosen = slots.filter((slot) => selected.has(slot.start));
        try {
            const result = await api.reserveFocusPlan(
                {
                    slots: chosen.map((slot) => ({
                        start: new Date(slot.start).toISOString(),
                        end: new Date(slot.end).toISOString(),
                    })),
                },
                snap.selectedAccountId,
            );
            if (result.status === 'cancelled') {
                setMessage(ru ? 'Создание отменено.' : 'Creation cancelled.');
                return;
            }
            setSubmitted(true);
            setExcluded((previous) => [...previous, ...chosen.slice(0, result.attempted)]);
            setMessage(
                `${ru ? 'Создано' : 'Created'}: ${result.created}/${result.total}.${result.status === 'partial' ? (ru ? ' Создание остановлено. Обновите календарь перед новым планом.' : ' Creation stopped. Refresh your calendar before planning again.') : ''}${result.uncertain ? (ru ? ' Результат последней отправки неизвестен. Проверьте Exchange; повторно этот блок не отправляется.' : ' The last delivery is uncertain. Check Exchange; this block will not be sent again.') : ''}`,
            );
        } catch (error) {
            setMessage(ipcMessage(error));
        } finally {
            lock.current = false;
            setBusy(false);
        }
    };
    return (
        <dialog
            ref={dialog}
            className='planning-dialog'
            aria-label={ru ? 'Focus Time на неделю' : 'Weekly Focus Time'}
            onCancel={(event) => {
                if (busy) event.preventDefault();
                else onClose();
            }}
        >
            <h2>{ru ? 'Focus Time на неделю' : 'Weekly Focus Time'}</h2>
            <p>
                {week[0].toLocaleDateString(calendarLocale(lang))} –{' '}
                {week[6].toLocaleDateString(calendarLocale(lang))} ·{' '}
                {ru ? 'Уже запланировано' : 'Already scheduled'}: {existing.length}
            </p>
            <AccountPicker snap={snap} fixed={busy} />
            <fieldset disabled={busy} className='planning-controls'>
                <label>
                    {ru ? 'Блоков за неделю' : 'Blocks per week'}{' '}
                    <select
                        className='field'
                        value={count}
                        onChange={(event) => {
                            setCount(Number(event.target.value));
                            setSlots([]);
                        }}
                    >
                        {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n}>{n}</option>
                        ))}
                    </select>
                </label>
                <label>
                    {ru ? 'Минут на блок' : 'Minutes per block'}{' '}
                    <select
                        className='field'
                        value={minutes}
                        onChange={(event) => {
                            setMinutes(Number(event.target.value));
                            setSlots([]);
                        }}
                    >
                        {[30, 60, 90, 120].map((n) => (
                            <option key={n}>{n}</option>
                        ))}
                    </select>
                </label>
                <button type='button' className='btn' onClick={generate}>
                    {ru ? 'Подобрать окна' : 'Find gaps'}
                </button>
            </fieldset>
            {slots.map((slot) => (
                <label className='planning-slot' key={slot.start}>
                    <input
                        type='checkbox'
                        disabled={busy || submitted}
                        checked={selected.has(slot.start)}
                        onChange={(event) =>
                            setSelected((previous) => {
                                const next = new Set(previous);
                                if (event.target.checked) next.add(slot.start);
                                else next.delete(slot.start);
                                return next;
                            })
                        }
                    />
                    {new Date(slot.start).toLocaleString(ru ? 'ru-RU' : 'en-GB')} –{' '}
                    {new Date(slot.end).toLocaleTimeString(ru ? 'ru-RU' : 'en-GB', {
                        hour: '2-digit',
                        minute: '2-digit',
                    })}
                </label>
            ))}
            {!!conflicted.length && (
                <div>
                    <h3>{ru ? 'Блоки с пересечениями' : 'Conflicting blocks'}</h3>
                    {conflicted.map((event) => (
                        <div className='planning-slot' key={event.id}>
                            <span>
                                {new Date(event.start).toLocaleString(calendarLocale(lang))}
                            </span>
                            <button
                                className='btn compact'
                                type='button'
                                disabled={busy}
                                onClick={() => {
                                    const replacement = weeklyFocusSlots(
                                        {
                                            ...snap,
                                            events: snap.events.filter(
                                                (item) => item.id !== event.id,
                                            ),
                                        },
                                        day,
                                        now,
                                        Math.round(
                                            (Date.parse(event.end) - Date.parse(event.start)) /
                                                60_000,
                                        ),
                                        1,
                                    )[0];
                                    if (replacement) onReplace(event, replacement);
                                    else
                                        setMessage(
                                            ru ? 'Нет окна для замены' : 'No replacement gap',
                                        );
                                }}
                            >
                                {ru ? 'Подобрать замену' : 'Find replacement'}
                            </button>
                        </div>
                    ))}
                </div>
            )}
            <p className='hint'>
                {ru
                    ? 'Учитываются все подключенные календари, включая скрытые. Перед созданием занятость проверяется повторно. Встречи не перемещаются автоматически.'
                    : 'All connected calendars are included, even hidden ones. Availability is rechecked before creation. Meetings are moved only after your confirmation.'}
            </p>
            {message && <p role='status'>{message}</p>}
            <div className='row'>
                <button
                    className='btn primary'
                    type='button'
                    disabled={busy || submitted || !selected.size || !slots.length}
                    onClick={() => {
                        void reserve();
                    }}
                >
                    {ru ? 'Создать выбранные блоки' : 'Create selected blocks'}
                </button>
                <button className='btn' type='button' disabled={busy} onClick={onClose}>
                    {ru ? 'Закрыть' : 'Close'}
                </button>
            </div>
        </dialog>
    );
}
