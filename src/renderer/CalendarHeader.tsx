import { calendarDateValue, dateOfCalendarDay } from '../shared/calendar';
import { startOfDay } from '../shared/events';
import { dayTitle } from '../shared/format';
import { dateIsLoaded, moveCalendar, overviewDays } from '../shared/productivity';

import { api } from './api';
import { CalendarScale } from './CalendarScale';
import { ipcMessage } from './hooks';
import { Icon } from './icons';
import { CalendarSearch } from './MeetingSearch';
import { OutboxButton } from './Outbox';
import { type useCalendar } from './useCalendar';

export function CalendarHeader({
    t,
    snap,
    query,
    setQuery,
    setActiveHit,
    results,
    activeIndex,
    open,
    input,
    advancedOpen,
    setAdvancedOpen,
    lang,
    setPalette,
    setMessage,
    chooseDay,
    day,
    mode,
    now,
    setMode,
    setCard,
    scale,
    setScale,
    dayEvents,
}: ReturnType<typeof useCalendar>['calendarHeader']) {
    return (
        <>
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
                    <OutboxButton
                        key={JSON.stringify([
                            snap.accounts?.map((a) => a.id),
                            snap.primaryAccountId,
                            snap.settings.privacyMode,
                        ])}
                        snap={snap}
                        ru={lang === 'ru'}
                    />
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
                                setCard(null);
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
        </>
    );
}
