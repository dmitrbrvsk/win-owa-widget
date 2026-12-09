import * as React from 'react';
import { useMemo, useState } from 'react';

import { calendarDateValue } from '../shared/calendar';
import {
    displayTitle,
    eventsOnDay,
    isEffectivelyCancelled,
    sameDay,
    startOfDay,
} from '../shared/events';
import { duration, hm, range } from '../shared/format';
import {
    type CalendarMode,
    canSuggestFocus,
    dateIsLoaded,
    dayBriefing,
    focusPrefill,
    focusSlot,
    overviewDays,
} from '../shared/productivity';
import { type WeekScale } from '../shared/timeline';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import { api } from './api';
import { eventColor, ipcMessage, useI18n } from './hooks';
import { Icon } from './icons';
import { WeekOverview } from './WeekOverview';

const iso = (ms: number) => new Date(ms).toISOString();
const locale = (lang: string) => (lang === 'ru' ? 'ru-RU' : 'en-GB');
const workdayOf = (snap: Snapshot) => ({
    startHour: snap.settings.workdayStartHour,
    endHour: snap.settings.workdayEndHour,
});

export function CalendarOverview({
    snap,
    day,
    mode,
    scale,
    now,
    onDay,
    onEvent,
}: {
    snap: Snapshot;
    day: Date;
    mode: Exclude<CalendarMode, 'day'>;
    scale: WeekScale;
    now: Date;
    onDay: (day: Date) => void;
    onEvent: (event: CalendarEvent) => void;
}) {
    const { lang, t } = useI18n(snap);
    const days = useMemo(() => overviewDays(day, mode), [day, mode]);
    const workday = workdayOf(snap);
    const ru = lang === 'ru';
    if (mode === 'week')
        return (
            <WeekOverview
                snap={snap}
                day={day}
                now={now}
                onDay={onDay}
                onEvent={onEvent}
                scale={scale}
            />
        );
    return (
        <section
            className='overview overview-month'
            data-scale={scale}
            aria-label={ru ? 'Месяц' : 'Month'}
        >
            {days.map((date) => {
                const loaded = dateIsLoaded(date, snap.sync, snap.demo);
                const list = eventsOnDay(snap.events, date)
                    .filter((e) => !isEffectivelyCancelled(e) && e.responseType !== 'declined')
                    .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
                const summary = dayBriefing(list, date, workday, now);
                const pct = Math.min(
                    100,
                    (summary.busyMinutes * 100) /
                        Math.max(1, summary.busyMinutes + summary.freeMinutes),
                );
                return (
                    <article
                        key={calendarDateValue(date)}
                        className={`overview-day${sameDay(date, now) ? ' today' : ''}${date.getMonth() === day.getMonth() ? '' : ' outside'}`}
                    >
                        <button type='button' className='overview-date' onClick={() => onDay(date)}>
                            {date.toLocaleDateString(locale(lang), {
                                weekday: 'short',
                                day: 'numeric',
                            })}
                        </button>
                        {loaded || list.length > 0 ? (
                            <React.Fragment>
                                <span className='hint'>
                                    {summary.count} · {duration(summary.busyMinutes, t)}
                                </span>
                                <div className='overview-meter' aria-label={`${Math.round(pct)}%`}>
                                    <i style={{ width: `${pct}%` }} />
                                </div>
                                {list.slice(0, 2).map((event) => (
                                    <button
                                        type='button'
                                        key={event.id}
                                        className='overview-event'
                                        style={{ borderInlineStartColor: eventColor(event) }}
                                        title={displayTitle(event)}
                                        onClick={() => onEvent(event)}
                                    >
                                        <span className='hint'>
                                            {event.isAllDay
                                                ? ru
                                                    ? 'Весь день'
                                                    : 'All day'
                                                : hm(event.start, lang)}
                                        </span>
                                        <span className='nowrap'>{displayTitle(event)}</span>
                                    </button>
                                ))}
                                {list.length > 2 && (
                                    <button
                                        type='button'
                                        className='btn compact'
                                        onClick={() => onDay(date)}
                                    >
                                        +{list.length - 2}
                                    </button>
                                )}
                            </React.Fragment>
                        ) : (
                            <span className='hint'>{ru ? 'Нет данных' : 'Not loaded'}</span>
                        )}
                    </article>
                );
            })}
        </section>
    );
}

export function DailyBriefing({ snap, now }: { snap: Snapshot; now: Date }) {
    const { t, lang } = useI18n(snap);
    const ru = lang === 'ru';
    const day = startOfDay(now);
    const hour = snap.settings.workdayStartHour;
    const [expanded, setExpanded] = useState(
        now.getHours() >= hour - 1 && now.getHours() < hour + 2,
    );
    if (!dateIsLoaded(day, snap.sync, snap.demo)) return null;
    const summary = dayBriefing(snap.events, day, workdayOf(snap), now);
    return (
        <details
            className='productivity-card briefing-card'
            open={expanded}
            onToggle={(e) => setExpanded(e.currentTarget.open)}
        >
            <summary>
                {ru ? 'Сводка дня' : 'Daily briefing'}
                <span className='briefing-summary-totals'>
                    {' · '}
                    {summary.count} · {duration(summary.busyMinutes, t)}
                </span>
            </summary>
            <div className='briefing-metrics'>
                <span>
                    {ru ? 'Встречи' : 'Meetings'}
                    <strong>{summary.count}</strong>
                </span>
                <span>
                    {ru ? 'Занято' : 'Busy'}
                    <strong>{duration(summary.busyMinutes, t)}</strong>
                </span>
                <span>
                    {ru ? 'Без встреч' : 'Without meetings'}
                    <strong>{duration(summary.freeMinutes, t)}</strong>
                </span>
            </div>
            <div className='briefing-details'>
                {summary.first && (
                    <div className='hint'>
                        {ru ? 'Первая встреча' : 'First meeting'}: {hm(summary.first.start, lang)}
                    </div>
                )}
                {summary.overlaps > 0 && (
                    <div className='msg'>
                        {ru ? 'Пересечения' : 'Overlaps'}: {summary.overlaps}
                    </div>
                )}
                {summary.pending > 0 && (
                    <div>
                        {ru ? 'Приглашения без ответа' : 'Unanswered invitations'}:{' '}
                        {summary.pending}
                    </div>
                )}
                {summary.nextFree && (
                    <div>
                        {ru ? 'Следующее окно' : 'Next gap'}:{' '}
                        {range(iso(summary.nextFree.start), iso(summary.nextFree.end), lang)}
                    </div>
                )}
                {snap.sync.phase !== 'ok' && (
                    <div className='hint'>
                        {ru ? 'По последним загруженным данным' : 'Based on last loaded data'}
                    </div>
                )}
            </div>
        </details>
    );
}

export function FocusTime({
    snap,
    day,
    now,
    onError,
}: {
    snap: Snapshot;
    day: Date;
    now: Date;
    onError: (error: string) => void;
}) {
    const { t, lang } = useI18n(snap);
    const ru = lang === 'ru';
    const [minutes, setMinutes] = useState(90);
    if (
        day < startOfDay(now) ||
        !canSuggestFocus(day, now, snap.sync, snap.demo, snap.settings.syncIntervalMinutes)
    )
        return null;
    const slot = focusSlot(snap.events, day, workdayOf(snap), now, minutes);
    return (
        <section className='productivity-card focus-card'>
            <div className='row'>
                <Icon name='clock' size={15} />
                <strong className='grow'>Focus Time</strong>
                <select
                    className='field'
                    aria-label={ru ? 'Длительность Focus Time' : 'Focus Time duration'}
                    value={minutes}
                    onChange={(e) => setMinutes(Number(e.target.value))}
                >
                    {[30, 60, 90, 120].map((n) => (
                        <option key={n} value={n}>
                            {duration(n, t)}
                        </option>
                    ))}
                </select>
            </div>
            {slot ? (
                <div className='row'>
                    <span className='grow tnum'>{range(iso(slot.start), iso(slot.end), lang)}</span>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() => {
                            void api
                                .openCreateMeeting(focusPrefill(slot, 'Focus Time'))
                                .catch((e) => onError(ipcMessage(e)));
                        }}
                    >
                        {ru ? 'Забронировать' : 'Reserve'}
                    </button>
                </div>
            ) : (
                <span className='hint'>{ru ? 'Нет подходящего окна' : 'No matching gap'}</span>
            )}
            <span className='hint'>
                {ru
                    ? 'Личная встреча без приглашений. Проверьте время перед сохранением.'
                    : 'Personal appointment, no invitations. Review the time before saving.'}
            </span>
        </section>
    );
}
