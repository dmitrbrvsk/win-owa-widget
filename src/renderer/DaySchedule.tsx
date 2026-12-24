import { type ReactNode } from 'react';

import { calendarDayLoaded } from '../shared/productivity';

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
    children,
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
}: DayScheduleProps & { children: ReactNode }) {
    const loaded = calendarDayLoaded(day, snap);
    return (
        <>
            <div className='popup-scroll popup-panels scroll'>
                {children}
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
            </div>
            {!loaded && dayEvents.every((event) => event.isAllDay) ? (
                <div className='calendar-placeholder' role='status'>
                    {t.dayNotLoaded}
                </div>
            ) : (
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
            )}
        </>
    );
}
