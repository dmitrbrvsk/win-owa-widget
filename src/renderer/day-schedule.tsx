import { calendarDayLoaded } from '../shared/productivity';

import { DayFree } from './free-time';
import { FocusTime } from './productivity';
import { Timeline } from './timeline';
import { type usePopup } from './use-popup';

type DayScheduleProps = Pick<
    ReturnType<typeof usePopup>['popupSchedule'],
    | 'snap'
    | 't'
    | 'lang'
    | 'day'
    | 'now'
    | 'isToday'
    | 'freeTime'
    | 'workday'
    | 'dayEvents'
    | 'toast'
    | 'join'
    | 'setOpen'
>;

export function DaySchedule({
    snap,
    t,
    lang,
    day,
    now,
    isToday,
    freeTime,
    workday,
    dayEvents,
    toast,
    join,
    setOpen,
}: DayScheduleProps) {
    const loaded = calendarDayLoaded(day, snap);
    if (!loaded && dayEvents.every((event) => event.isAllDay))
        return (
            <div className='calendar-placeholder' role='status'>
                {t.dayNotLoaded}
            </div>
        );
    return (
        <>
            {loaded && (
                <>
                    <DayFree
                        {...freeTime}
                        isToday={isToday}
                        workdayOver={now.getHours() >= workday.endHour}
                        t={t}
                        lang={lang}
                    />
                    <FocusTime snap={snap} day={day} now={now} onError={toast} />
                </>
            )}
            <Timeline
                events={dayEvents}
                day={day}
                now={now}
                workday={workday}
                t={t}
                lang={lang}
                onOpen={setOpen}
                onJoin={join}
                noteIds={snap.noteIds}
                free={loaded ? freeTime.free : undefined}
                emptyText={dayEvents.length ? t.calendarEmptyDay : t.noMeetings}
            />
        </>
    );
}
