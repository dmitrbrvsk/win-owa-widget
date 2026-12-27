import * as React from 'react';
import { useLayoutEffect } from 'react';

import { calendarDateValue } from '../shared/calendar';
import { displayTitle, eventsOnDay, isEffectivelyCancelled, sameDay } from '../shared/events';
import { hm } from '../shared/format';
import { calendarDayLoaded, overviewDays } from '../shared/productivity';
import { layoutDay, visibleRange, type WeekScale } from '../shared/timeline';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import {
    calendarDragProps,
    calendarDropProps,
    ResizeHandle,
    type TimeProposal,
} from './calendar-drag';
import { eventColor, useI18n } from './hooks';
import { useCalendarScale } from './use-calendar-scale';

export function WeekOverview({
    snap,
    day,
    now,
    onDay,
    onEvent,
    onReschedule,
    scale = 'auto',
}: {
    snap: Snapshot;
    onReschedule?: TimeProposal;
    day: Date;
    now: Date;
    scale?: WeekScale;
    onDay: (day: Date) => void;
    onEvent: (event: CalendarEvent) => void;
}) {
    const { lang } = useI18n(snap);
    const ru = lang === 'ru';
    const days = overviewDays(day, 'week').map((date) => {
        const events = eventsOnDay(snap.events, date).filter(
            (e) => !isEffectivelyCancelled(e) && e.responseType !== 'declined',
        );
        return {
            date,
            allDay: events.filter((e) => e.isAllDay),
            blocks: layoutDay(events, date),
            loaded: calendarDayLoaded(date, snap),
        };
    });
    const { startMin, endMin } = visibleRange(
        days.flatMap((d) => d.blocks),
        {
            startHour: snap.settings.workdayStartHour,
            endHour: snap.settings.workdayEndHour,
        },
    );
    const hoursCount = (endMin - startMin) / 60;
    const {
        scroll: scrollRef,
        header,
        hourPx,
    } = useCalendarScale<HTMLElement>(hoursCount, scale, 54);
    const height = hoursCount * hourPx;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const weekKey = calendarDateValue(days[0].date);
    // Open at the current time when the week holds today, as the day view does.
    useLayoutEffect(() => {
        const starts = days.flatMap((d) => d.blocks.map((b) => b.startMin));
        const first = starts.length ? Math.min(...starts) : snap.settings.workdayStartHour * 60;
        const anchor = days.some((d) => sameDay(now, d.date)) ? nowMin : first;
        if (scrollRef.current)
            scrollRef.current.scrollTop = Math.max(0, ((anchor - 60 - startMin) * hourPx) / 60);
        // Once per week: clock ticks and sync must not move what the person scrolled to.
        // eslint-disable-next-line react-x/exhaustive-deps
    }, [weekKey]);
    const hours = Array.from({ length: hoursCount }, (_, i) => startMin / 60 + i);
    return (
        <section
            ref={scrollRef}
            className='week-scroll'
            aria-label={ru ? 'Недельный календарь' : 'Weekly calendar'}
        >
            <div className='week-grid'>
                <div ref={header} className='week-head' />
                {days.map(({ date, allDay, loaded }) => (
                    <div
                        key={calendarDateValue(date)}
                        className={`week-head${sameDay(now, date) ? ' today' : ''}`}
                    >
                        <button type='button' className='overview-date' onClick={() => onDay(date)}>
                            {date.toLocaleDateString(ru ? 'ru-RU' : 'en-GB', {
                                weekday: 'short',
                                day: 'numeric',
                                month: 'short',
                            })}
                        </button>
                        {!loaded && (
                            <span className='hint'>{ru ? 'Нет данных' : 'Not loaded'}</span>
                        )}
                        {allDay.slice(0, 2).map((e) => (
                            <button
                                type='button'
                                key={e.id}
                                className='overview-event nowrap'
                                title={displayTitle(e)}
                                onClick={() => onEvent(e)}
                            >
                                {displayTitle(e)}
                            </button>
                        ))}
                        {allDay.length > 2 && (
                            <button
                                type='button'
                                className='btn compact'
                                onClick={() => onDay(date)}
                            >
                                +{allDay.length - 2}
                            </button>
                        )}
                    </div>
                ))}
                <div className='week-axis' style={{ height }}>
                    {hours.map((hour) => (
                        <span key={hour} style={{ top: ((hour * 60 - startMin) * hourPx) / 60 }}>
                            {String(hour).padStart(2, '0')}:00
                        </span>
                    ))}
                </div>
                {days.map(({ date, blocks, loaded }) => (
                    <div
                        key={calendarDateValue(date)}
                        className={`week-track${loaded ? '' : ' unloaded'}`}
                        {...calendarDropProps(
                            snap.events,
                            date,
                            startMin,
                            hourPx,
                            loaded ? onReschedule : undefined,
                        )}
                        style={{ height }}
                    >
                        {hours.map((hour) => (
                            <div
                                key={hour}
                                className='week-hour'
                                style={{ top: ((hour * 60 - startMin) * hourPx) / 60 }}
                            />
                        ))}
                        {blocks.map(({ event, startMin: from, endMin: to, lane, lanes }) => {
                            const durationPx = ((to - from) * hourPx) / 60;
                            const eventHeight = Math.max(18, durationPx);
                            // Two borders, two padding pixels, a 2px gap and a 14px time line.
                            const titleLines = Math.floor((eventHeight - 20) / 14);
                            return (
                                <React.Fragment key={event.id}>
                                    <button
                                        {...calendarDragProps(
                                            event,
                                            date,
                                            hourPx,
                                            loaded && !!onReschedule,
                                        )}
                                        type='button'
                                        className={
                                            titleLines < 1
                                                ? 'week-event week-event-inline'
                                                : 'week-event'
                                        }
                                        style={{
                                            top: ((from - startMin) * hourPx) / 60,
                                            height: eventHeight,
                                            left: `${(lane * 100) / lanes}%`,
                                            width: `${100 / lanes}%`,
                                            borderInlineStartColor: eventColor(event),
                                            ['--week-title-lines' as string]: Math.max(
                                                1,
                                                titleLines,
                                            ),
                                        }}
                                        title={`${hm(event.start, lang)}–${hm(event.end, lang)} · ${displayTitle(event)}`}
                                        onClick={() => onEvent(event)}
                                    >
                                        <span className='week-event-time tnum'>
                                            {hm(event.start, lang)}
                                        </span>
                                        <span className='week-event-title'>
                                            {displayTitle(event)}
                                        </span>
                                    </button>
                                    {onReschedule && loaded && (
                                        <ResizeHandle
                                            event={event}
                                            hourPx={hourPx}
                                            onProposal={onReschedule}
                                            onOpen={onEvent}
                                            short={titleLines < 1}
                                            lang={lang}
                                            style={{
                                                // Anchor to the real end, even when the card has a minimum height.
                                                top: ((to - startMin) * hourPx) / 60,
                                                maxHeight: durationPx,
                                                left: `${(lane * 100) / lanes}%`,
                                                width: `${100 / lanes}%`,
                                            }}
                                        />
                                    )}
                                </React.Fragment>
                            );
                        })}
                        {sameDay(date, now) && nowMin >= startMin && nowMin < endMin && (
                            <div
                                className='week-now'
                                style={{ top: ((nowMin - startMin) * hourPx) / 60 }}
                            />
                        )}
                    </div>
                ))}
            </div>
        </section>
    );
}
