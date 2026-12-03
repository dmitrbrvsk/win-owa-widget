import { calendarDateValue } from '../shared/calendar';
import { displayTitle, eventsOnDay, isEffectivelyCancelled, sameDay } from '../shared/events';
import { hm } from '../shared/format';
import { dateIsLoaded, overviewDays } from '../shared/productivity';
import { layoutDay, visibleRange } from '../shared/timeline';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import { eventColor, useI18n } from './hooks';

export function WeekOverview({
    snap,
    day,
    now,
    onDay,
    onEvent,
}: {
    snap: Snapshot;
    day: Date;
    now: Date;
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
            loaded: dateIsLoaded(date, snap.sync, snap.demo),
        };
    });
    const { startMin, endMin } = visibleRange(
        days.flatMap((d) => d.blocks),
        {
            startHour: snap.settings.workdayStartHour,
            endHour: snap.settings.workdayEndHour,
        },
    );
    const hourPx = 54;
    const height = ((endMin - startMin) * hourPx) / 60;
    const hours = Array.from(
        { length: Math.ceil((endMin - startMin) / 60) },
        (_, i) => startMin / 60 + i,
    );
    return (
        <section
            className='week-scroll'
            aria-label={ru ? 'Недельный календарь' : 'Weekly calendar'}
        >
            <div className='week-grid'>
                <div className='week-head' />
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
                        style={{ height }}
                    >
                        {hours.map((hour) => (
                            <div
                                key={hour}
                                className='week-hour'
                                style={{ top: ((hour * 60 - startMin) * hourPx) / 60 }}
                            />
                        ))}
                        {blocks.map(({ event, startMin: from, endMin: to, lane, lanes }) => (
                            <button
                                key={event.id}
                                type='button'
                                className='week-event'
                                style={{
                                    top: ((from - startMin) * hourPx) / 60,
                                    height: Math.max(18, ((to - from) * hourPx) / 60),
                                    left: `${(lane * 100) / lanes}%`,
                                    width: `${100 / lanes}%`,
                                    borderInlineStartColor: eventColor(event),
                                }}
                                title={`${hm(event.start, lang)}–${hm(event.end, lang)} · ${displayTitle(event)}`}
                                onClick={() => onEvent(event)}
                            >
                                <span className='hint'>{hm(event.start, lang)}</span>
                                <span className='nowrap'>{displayTitle(event)}</span>
                            </button>
                        ))}
                        {sameDay(date, now) &&
                            now.getHours() * 60 + now.getMinutes() >= startMin &&
                            now.getHours() * 60 + now.getMinutes() < endMin && (
                                <div
                                    className='week-now'
                                    style={{
                                        top:
                                            ((now.getHours() * 60 + now.getMinutes() - startMin) *
                                                hourPx) /
                                            60,
                                    }}
                                />
                            )}
                    </div>
                ))}
            </div>
        </section>
    );
}
