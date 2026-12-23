import { dateIsLoaded } from '../shared/productivity';

import { DayFree } from './FreeTime';
import { FocusTime } from './Productivity';
import { Timeline } from './Timeline';
import { type usePopup } from './usePopup';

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
    // An empty list proves a free day only when the calendar for that date has been received.
    if (!dateIsLoaded(day, snap.sync, snap.demo) && !dayEvents.length)
        return (
            <div className='calendar-placeholder' role='status'>
                {t.dayNotLoaded}
            </div>
        );
    return (
        <>
            <DayFree
                {...freeTime}
                isToday={isToday}
                workdayOver={now.getHours() >= workday.endHour}
                t={t}
                lang={lang}
            />
            <FocusTime snap={snap} day={day} now={now} onError={toast} />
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
                free={freeTime.free}
            />
        </>
    );
}
