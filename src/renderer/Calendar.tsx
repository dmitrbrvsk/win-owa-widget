import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { calendarDateValue, calendarView, dateOfCalendarDay } from '../shared/calendar';
import { displayTitle, eventsOnDay, joinUrlForActions, startOfDay } from '../shared/events';
import { dayTitle } from '../shared/format';
import {
    type CalendarMode,
    dateIsLoaded,
    moveCalendar,
    overviewDays,
} from '../shared/productivity';
import { searchEvents } from '../shared/search';
import { type WeekScale } from '../shared/timeline';
import { type CalendarEvent, type CalendarSelection, type Snapshot } from '../shared/types';

import { AccountFilters, useCalendarEvents } from './AccountControls';
import { AdvancedSearch } from './AdvancedSearch';
import { AllDayMeetings } from './AllDayMeetings';
import { api } from './api';
import { CacheWriteWarning } from './CacheWriteWarning';
import { CalendarScale } from './CalendarScale';
import { CommandPalette } from './CommandPalette';
import { Detail } from './Detail';
import { DayFree, useFreeTime } from './FreeTime';
import { ipcMessage, useI18n, useNow } from './hooks';
import { Icon } from './icons';
import { MailButton } from './MailButton';
import { CalendarSearch, SearchResults } from './MeetingSearch';
import { CalendarOverview, DailyBriefing, FocusTime } from './Productivity';
import { Timeline } from './Timeline';

export function Calendar({ snap }: { snap: Snapshot }) {
    const { t, lang } = useI18n(snap);
    const shownEvents = useCalendarEvents(snap);
    const now = useNow(15_000);
    const [mode, setMode] = useState<CalendarMode>('day');
    const [scale, setScale] = useState<WeekScale>('auto');
    const [palette, setPalette] = useState(false);
    const [day, setDay] = useState(() => startOfDay(new Date()));
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [activeHit, setActiveHit] = useState(0);
    const [message, setMessage] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const liveEvents = useRef(snap.events);
    useEffect(() => {
        liveEvents.current = snap.events;
    }, [snap.events]);

    useEffect(() => {
        let alive = true;
        const apply = (selection: CalendarSelection | null) => {
            if (!alive) return;
            const view = calendarView(selection, liveEvents.current, new Date());
            setDay(view.day);
            setMode('day');
            setSelectedId(view.eventId);
            setAdvancedOpen(false);
            setQuery('');
        };
        const off = api.onCalendarSelection(apply);
        void api
            .getCalendarSelection()
            .then(apply)
            .catch((e) => alive && setMessage(ipcMessage(e)));
        return () => {
            alive = false;
            off();
        };
    }, []);

    useEffect(() => {
        const find = (event: KeyboardEvent) => {
            if (palette) return;
            if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyK') {
                event.preventDefault();
                setPalette(true);
            }
            if ((event.ctrlKey || event.metaKey) && event.code === 'KeyF') {
                event.preventDefault();
                input.current?.focus();
                input.current?.select();
            }
        };
        window.addEventListener('keydown', find);
        return () => window.removeEventListener('keydown', find);
    }, [palette]);

    useEffect(() => {
        if (!message) return;
        const timer = setTimeout(() => setMessage(''), 5000);
        return () => clearTimeout(timer);
    }, [message]);

    const dayEvents = useMemo(() => eventsOnDay(shownEvents, day), [shownEvents, day]);
    const workday = {
        startHour: snap.settings.workdayStartHour,
        endHour: snap.settings.workdayEndHour,
    };
    const freeTime = useFreeTime(snap.settings.showFreeTime, snap.events, day, workday, now);
    const today = day.toDateString() === now.toDateString();
    const allDay = dayEvents.filter((event) => event.isAllDay);
    const selected = dayEvents.find((event) => event.id === selectedId);
    const results = useMemo(() => searchEvents(shownEvents, query, now), [shownEvents, query, now]);
    const activeIndex = Math.max(0, Math.min(activeHit, results.length - 1));
    const searchingText = !!query.trim();
    const searching = searchingText || advancedOpen;
    const chooseDay = (next: Date) => {
        setDay(next);
        setSelectedId(null);
        setQuery('');
        setAdvancedOpen(false);
    };
    const open = (event: CalendarEvent) => {
        setMode('day');
        setDay(startOfDay(new Date(event.start)));
        setSelectedId(event.id);
        setAdvancedOpen(false);
        setQuery('');
    };
    const join = (event: CalendarEvent) => {
        const url = joinUrlForActions(event);
        if (url) void api.openUrl(url).catch((e) => setMessage(ipcMessage(e)));
    };
    return (
        <main className='calendar-view'>
            <header className='calendar-toolbar'>
                <div className='calendar-brand'>
                    <Icon name='calendar' size={24} />
                    <div>
                        <h1>{t.calendarTitle}</h1>
                        <span className='hint'>OWA Widget{snap.demo ? ` · ${t.demo}` : ''}</span>
                    </div>
                </div>
                <CalendarSearch
                    query={query}
                    onQuery={(value) => {
                        setQuery(value);
                        setActiveHit(0);
                    }}
                    onClose={() => setQuery('')}
                    onStep={(delta) =>
                        results.length &&
                        setActiveHit((activeIndex + delta + results.length) % results.length)
                    }
                    onEnter={() => results[activeIndex] && open(results[activeIndex])}
                    activeIndex={activeIndex}
                    hasResults={results.length > 0}
                    inputRef={input}
                    t={t}
                    advancedOpen={advancedOpen}
                    setAdvancedOpen={setAdvancedOpen}
                    lang={lang}
                />
                <div className='calendar-actions'>
                    <MailButton snap={snap} />
                    <button
                        type='button'
                        className='icon-btn'
                        title={t.hotkeyPalette}
                        aria-label={t.hotkeyPalette}
                        onClick={() => setPalette(true)}
                    >
                        <Icon name='command' />
                    </button>
                    <button
                        type='button'
                        className='btn primary'
                        onClick={() => {
                            void api.openCreateMeeting().catch((e) => setMessage(ipcMessage(e)));
                        }}
                    >
                        <Icon name='plus' />
                        {t.createMeeting}
                    </button>
                    <button
                        type='button'
                        className='icon-btn'
                        title={t.findTime}
                        aria-label={t.findTime}
                        onClick={() => {
                            void api.openAvailability().catch((e) => setMessage(ipcMessage(e)));
                        }}
                    >
                        <Icon name='findTime' />
                    </button>
                    <button
                        type='button'
                        className='icon-btn'
                        title={t.privacyOn}
                        aria-label={t.privacyOn}
                        onClick={() => {
                            void api.setPrivacyMode(true).catch((e) => setMessage(ipcMessage(e)));
                        }}
                    >
                        <Icon name='lock' />
                    </button>
                    <button
                        type='button'
                        className='icon-btn'
                        title={t.settings}
                        aria-label={t.settings}
                        onClick={() => {
                            void api.openSettings().catch((e) => setMessage(ipcMessage(e)));
                        }}
                    >
                        <Icon name='gear' />
                    </button>
                </div>
            </header>
            <div className='calendar-datebar'>
                <button
                    type='button'
                    className='icon-btn'
                    title={t.prevDay}
                    aria-label={t.prevDay}
                    onClick={() => chooseDay(moveCalendar(day, mode, -1))}
                >
                    <Icon name='chevL' />
                </button>
                <button
                    type='button'
                    className='icon-btn'
                    title={t.nextDay}
                    aria-label={t.nextDay}
                    onClick={() => chooseDay(moveCalendar(day, mode, 1))}
                >
                    <Icon name='chevR' />
                </button>
                <h2>
                    {mode === 'day'
                        ? dayTitle(day, startOfDay(now), t, lang)
                        : mode === 'month'
                          ? day.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', {
                                month: 'long',
                                year: 'numeric',
                            })
                          : `${overviewDays(day, 'week')[0].toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB')} – ${overviewDays(day, 'week')[6].toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB')}`}
                </h2>
                <div className='calendar-modes' role='group' aria-label={t.calendarTitle}>
                    {(['day', 'week', 'month'] as const).map((value) => (
                        <button
                            key={value}
                            type='button'
                            className='btn compact'
                            aria-pressed={mode === value}
                            onClick={() => {
                                setMode(value);
                                setAdvancedOpen(false);
                                setQuery('');
                                setSelectedId(null);
                            }}
                        >
                            {lang === 'ru'
                                ? { day: 'День', week: 'Неделя', month: 'Месяц' }[value]
                                : { day: 'Day', week: 'Week', month: 'Month' }[value]}
                        </button>
                    ))}
                </div>
                <CalendarScale lang={lang} scale={scale} onChange={setScale} />
                <input
                    className='field calendar-date'
                    type='date'
                    min='1970-01-01'
                    max='2200-12-31'
                    value={calendarDateValue(day)}
                    aria-label={t.calendarPickDay}
                    onChange={(event) => {
                        if (event.target.value && event.target.validity.valid)
                            chooseDay(dateOfCalendarDay(event.target.value));
                    }}
                />
                <button
                    type='button'
                    className='btn compact'
                    onClick={() => chooseDay(startOfDay(new Date()))}
                >
                    {t.today}
                </button>
                <span className='grow' />
                {mode === 'day' && (
                    <span className='hint calendar-count'>
                        {dateIsLoaded(day, snap.sync, snap.demo)
                            ? t.calendarDayCount(dayEvents.length)
                            : lang === 'ru'
                              ? 'Нет данных'
                              : 'Not loaded'}
                    </span>
                )}
            </div>
            <AccountFilters snap={snap} />
            {!searching && mode !== 'day' ? (
                <CalendarOverview
                    snap={{ ...snap, events: shownEvents }}
                    day={day}
                    mode={mode}
                    scale={scale}
                    now={now}
                    onEvent={open}
                    onDay={(date) => {
                        chooseDay(date);
                        setMode('day');
                    }}
                />
            ) : (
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
                        ) : dateIsLoaded(day, snap.sync, snap.demo) || dayEvents.length > 0 ? (
                            <React.Fragment>
                                {today && <DailyBriefing snap={snap} now={now} />}
                                <FocusTime snap={snap} day={day} now={now} onError={setMessage} />
                                <AllDayMeetings
                                    key={day.toDateString()}
                                    events={allDay}
                                    t={t}
                                    onOpen={open}
                                    selectedId={selectedId}
                                />
                                <DayFree
                                    {...freeTime}
                                    isToday={today}
                                    workdayOver={now.getHours() >= workday.endHour}
                                    t={t}
                                    lang={lang}
                                />
                                <Timeline
                                    events={dayEvents}
                                    day={day}
                                    now={now}
                                    workday={workday}
                                    scale={scale}
                                    free={freeTime.free}
                                    t={t}
                                    lang={lang}
                                    onOpen={open}
                                    onJoin={join}
                                    noteIds={snap.noteIds}
                                    emptyText={t.calendarEmptyDay}
                                    selectedId={selectedId}
                                />
                            </React.Fragment>
                        ) : (
                            <div className='calendar-placeholder'>
                                {lang === 'ru'
                                    ? 'Календарь на эту дату не загружен'
                                    : 'Calendar data for this date is not loaded'}
                            </div>
                        )}
                    </section>
                    <aside
                        className='calendar-inspector'
                        aria-label={selected ? displayTitle(selected) : t.calendarChooseMeeting}
                    >
                        {selected ? (
                            <Detail
                                account={snap.participantGroups.account}
                                key={selected.id}
                                event={selected}
                                events={snap.events}
                                t={t}
                                lang={lang}
                                onClose={() => setSelectedId(null)}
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
            )}
            <footer className='calendar-footer'>
                <span className='hint'>{t.calendarLoadedHint}</span>
                <span className='grow' />
                {snap.sync.phase === 'error' && (
                    <span className='msg bad' role='status'>
                        {snap.sync.error}
                    </span>
                )}
                <CacheWriteWarning sync={snap.sync} t={t} />
                {snap.sync.phase === 'syncing' && (
                    <span className='hint' role='status'>
                        {t.syncing}
                    </span>
                )}
                <button
                    type='button'
                    className='icon-btn small'
                    title={t.refresh}
                    aria-label={t.refresh}
                    disabled={snap.sync.phase === 'syncing'}
                    onClick={() => {
                        void api.syncNow().catch((e) => setMessage(ipcMessage(e)));
                    }}
                >
                    <Icon name='refresh' />
                </button>
                <span className='ter'>v{snap.version}</span>
            </footer>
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
