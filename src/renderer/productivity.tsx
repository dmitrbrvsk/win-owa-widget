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
    calendarDayLoaded,
    type CalendarMode,
    dayBriefing,
    isoTime,
    overviewDays,
    workdayOf,
} from '../shared/productivity';
import { type WeekScale } from '../shared/timeline';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import { useCalendarEvents } from './account-controls';
import { type TimeProposal } from './calendar-drag';
import { eventColor, useI18n } from './hooks';
import { WeekOverview } from './week-overview';

const locale = (lang: string) => (lang === 'ru' ? 'ru-RU' : 'en-GB');

export function CalendarOverview({
    snap,
    day,
    mode,
    scale,
    now,
    onDay,
    onEvent,
    onReschedule,
}: {
    snap: Snapshot;
    onReschedule?: TimeProposal;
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
                onReschedule={onReschedule}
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
                const loaded = calendarDayLoaded(date, snap);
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
                                    {summary.count
                                        ? `${t.statsMeetingsN(summary.count)} · ${duration(summary.busyMinutes, t)}`
                                        : ru
                                          ? 'Свободно'
                                          : 'Free'}
                                </span>
                                <div className='overview-meter' aria-label={`${Math.round(pct)}%`}>
                                    <i style={{ width: `${pct}%` }} />
                                </div>
                                {list.map((event) => (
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
                                        <span className='month-event-title'>
                                            {displayTitle(event)}
                                        </span>
                                    </button>
                                ))}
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

export function DailyBriefing({
    snap,
    now,
    compact = false,
}: {
    snap: Snapshot;
    now: Date;
    /** Only the totals, where the card shares a line with others. */
    compact?: boolean;
}) {
    const { t, lang } = useI18n(snap);
    const ru = lang === 'ru';
    const day = startOfDay(now);
    const hour = snap.settings.workdayStartHour;
    // Opens by itself in the morning, except where that would push the schedule out of sight.
    const [expanded, setExpanded] = useState(
        !compact && now.getHours() >= hour - 1 && now.getHours() < hour + 2,
    );
    const shown = useCalendarEvents(snap);
    if (!calendarDayLoaded(day, snap)) return null;
    const summary = dayBriefing(shown, day, workdayOf(snap), now, snap.events);
    return (
        <details
            className='productivity-card briefing-card'
            open={expanded}
            onToggle={(e) => setExpanded(e.currentTarget.open)}
        >
            <summary>
                <span className={compact ? 'sr-only' : undefined}>
                    {ru ? 'Сводка дня' : 'Daily briefing'}
                    {' · '}
                </span>
                <span className='briefing-summary-totals'>
                    {t.statsMeetingsN(summary.count)}
                    {' · '}
                    {duration(summary.busyMinutes, t)}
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
                        {range(
                            isoTime(summary.nextFree.start),
                            isoTime(summary.nextFree.end),
                            lang,
                        )}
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
