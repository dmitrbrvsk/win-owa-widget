import * as React from 'react';

import { displayTitle } from '../shared/events';
import { calendarDayLoaded } from '../shared/productivity';
import { type Snapshot } from '../shared/types';

import { AccountFilters } from './AccountControls';
import { AdvancedSearch } from './AdvancedSearch';
import { AllDayMeetings } from './AllDayMeetings';
import { CalendarFooter } from './CalendarFooter';
import { CalendarHeader } from './CalendarHeader';
import { CommandPalette } from './CommandPalette';
import { Detail } from './Detail';
import { DayFree } from './FreeTime';
import { Icon } from './icons';
import { SearchResults } from './MeetingSearch';
import { CalendarOverview, DailyBriefing, FocusTime } from './Productivity';
import { Timeline } from './Timeline';
import { useCalendar } from './useCalendar';
import { Vacation } from './Vacation';

export function Calendar({ snap }: { snap: Snapshot }) {
    const {
        planning,
        lang,
        searching,
        mode,
        t,
        shownEvents,
        open,
        advancedOpen,
        setAdvancedOpen,
        searchingText,
        query,
        results,
        activeIndex,
        now,
        join,
        day,
        dayEvents,
        today,
        setMessage,
        allDay,
        selectedId,
        freeTime,
        workday,
        scale,
        selected,
        setCard,
        chooseDay,
        setMode,
        palette,
        setPalette,
        message,
        calendarHeader,
    } = useCalendar(snap);
    const loaded = calendarDayLoaded(day, snap);
    return (
        <main className='calendar-view'>
            <CalendarHeader {...calendarHeader} />
            <AccountFilters snap={snap} />
            <div className='calendar-planning-toolbar'>
                <button type='button' className='btn compact' onClick={planning.openWeekly}>
                    {lang === 'ru' ? 'План Focus Time на неделю' : 'Weekly Focus Time plan'}
                </button>
                {!snap.settings.privacyMode && (
                    <Vacation
                        key={JSON.stringify([
                            snap.primaryAccountId,
                            snap.participantGroups.account,
                        ])}
                        snap={snap}
                        ru={lang === 'ru'}
                        now={now}
                    />
                )}
                <span className='hint'>
                    {lang === 'ru'
                        ? 'Свои встречи можно перетаскивать; нижний край меняет длительность.'
                        : 'Drag your own meetings; resize using the bottom edge.'}
                </span>
            </div>
            {searching || mode === 'day' ? (
                <div className='calendar-columns'>
                    <section
                        className='calendar-schedule'
                        aria-label={searching ? t.searchResults : t.calendarTitle}
                    >
                        {searching ? (
                            <React.Fragment>
                                <AdvancedSearch
                                    events={shownEvents}
                                    lang={lang}
                                    onOpen={open}
                                    expanded={advancedOpen}
                                    onExpandedChange={setAdvancedOpen}
                                />
                                {searchingText && (
                                    <SearchResults
                                        query={query}
                                        results={results}
                                        activeIndex={activeIndex}
                                        now={now}
                                        t={t}
                                        lang={lang}
                                        onOpen={open}
                                        onJoin={join}
                                    />
                                )}
                            </React.Fragment>
                        ) : loaded || dayEvents.length > 0 ? (
                            <React.Fragment>
                                {today && <DailyBriefing snap={snap} now={now} />}
                                {loaded && (
                                    <FocusTime
                                        snap={snap}
                                        day={day}
                                        now={now}
                                        onError={setMessage}
                                    />
                                )}
                                <AllDayMeetings
                                    key={day.toDateString()}
                                    events={allDay}
                                    t={t}
                                    onOpen={open}
                                    selectedId={selectedId}
                                />
                                {loaded && (
                                    <DayFree
                                        {...freeTime}
                                        isToday={today}
                                        workdayOver={now.getHours() >= workday.endHour}
                                        t={t}
                                        lang={lang}
                                    />
                                )}
                                <Timeline
                                    events={dayEvents}
                                    onReschedule={planning.proposeTime}
                                    day={day}
                                    now={now}
                                    workday={workday}
                                    scale={scale}
                                    free={loaded ? freeTime.free : undefined}
                                    t={t}
                                    lang={lang}
                                    onOpen={open}
                                    onJoin={join}
                                    noteIds={snap.noteIds}
                                    emptyText={loaded ? t.calendarEmptyDay : t.dayNotLoaded}
                                    selectedId={selectedId}
                                />
                            </React.Fragment>
                        ) : (
                            <div className='calendar-placeholder'>{t.dayNotLoaded}</div>
                        )}
                    </section>
                    <aside
                        className='calendar-inspector'
                        aria-label={selected ? displayTitle(selected) : t.calendarChooseMeeting}
                    >
                        {selected ? (
                            <Detail
                                hours={snap.settings}
                                now={now}
                                snap={snap}
                                account={snap.participantGroups.account}
                                key={selected.id}
                                event={selected}
                                events={snap.events}
                                t={t}
                                lang={lang}
                                onClose={() => setCard(null)}
                                onJoin={join}
                                toast={setMessage}
                            />
                        ) : (
                            <div className='calendar-placeholder'>
                                <Icon name='calendar' size={40} />
                                <h2>{t.calendarChooseMeeting}</h2>
                                <p>{t.calendarChooseHint}</p>
                            </div>
                        )}
                    </aside>
                </div>
            ) : (
                <CalendarOverview
                    snap={{ ...snap, events: shownEvents }}
                    day={day}
                    mode={mode}
                    scale={scale}
                    now={now}
                    onEvent={open}
                    onReschedule={planning.proposeTime}
                    onDay={(date) => {
                        chooseDay(date);
                        setMode('day');
                    }}
                />
            )}
            <CalendarFooter snap={snap} setMessage={setMessage} />
            {planning.dialogs}
            {palette && (
                <CommandPalette
                    snap={snap}
                    now={now}
                    onClose={() => setPalette(false)}
                    onError={setMessage}
                    onEvent={open}
                />
            )}
            {message && (
                <div className='toast' role='status'>
                    {message}
                </div>
            )}
        </main>
    );
}
