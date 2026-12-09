import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { calendarDateValue } from '../shared/calendar';
import { conflictsOf } from '../shared/conflicts';
import {
    activeMeetings,
    addDays,
    displayTitle,
    eventsOnDay,
    joinUrlForActions,
    minutesBetween,
    nextMeetingGroup,
    pendingInvitations,
    sameDay,
    startOfDay,
} from '../shared/events';
import { dayTitle, duration, hm, range, shortDay } from '../shared/format';
import { urlHost } from '../shared/meetingUrl';
import { searchEvents } from '../shared/search';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import { AccountFilters, useCalendarEvents } from './AccountControls';
import { AdvancedSearch } from './AdvancedSearch';
import { AllDayMeetings } from './AllDayMeetings';
import { api } from './api';
import { CacheWriteWarning } from './CacheWriteWarning';
import { CommandPalette } from './CommandPalette';
import { Detail } from './Detail';
import { DayFree, useFreeTime } from './FreeTime';
import { eventColor, ipcMessage, joinHost, useI18n, useNow } from './hooks';
import { Icon } from './icons';
import { MailButton } from './MailButton';
import { Favorites } from './MeetingExtras';
import { meetingMenuProps } from './meetingMenu';
import { SearchBox, SearchResults } from './MeetingSearch';
import { DailyBriefing, FocusTime } from './Productivity';
import { Timeline } from './Timeline';
import { UpdateNoticeBanner } from './UpdateCheck';

function ToolbarButton({
    label,
    visible = true,
    icon,
    onClick,
}: {
    label: string;
    visible?: boolean;
    icon: string;
    onClick: () => void;
}) {
    if (!visible) return null;
    return (
        <button
            type='button'
            className='icon-btn'
            title={label}
            aria-label={label}
            onClick={onClick}
        >
            <Icon name={icon} size={16} />
        </button>
    );
}

export function Popup({ snap }: { snap: Snapshot }) {
    const now = useNow(15_000);
    const { t, lang } = useI18n(snap);
    const shownEvents = useCalendarEvents(snap);
    const today = startOfDay(now);
    const [day, setDay] = useState(today);
    const [palette, setPalette] = useState(false);
    const [open, setOpen] = useState<CalendarEvent | null>(null);
    const [invitesOpen, setInvitesOpen] = useState(false);
    const [toastMsg, setToastMsg] = useState<string | null>(null);
    const [searching, setSearching] = useState(false);
    const [query, setQuery] = useState('');
    const [activeHit, setActiveHit] = useState(0);
    const searchInput = useRef<HTMLInputElement>(null);

    // A new day starts: follow it if the user was looking at "today".
    const [lastToday, setLastToday] = useState(today.getTime());
    if (today.getTime() !== lastToday) {
        if (day.getTime() === lastToday) setDay(today);
        setLastToday(today.getTime());
    }

    const closeSearch = useCallback(() => {
        setSearching(false);
        setQuery('');
        setActiveHit(0);
    }, []);

    // Reopened from the tray: jump back to today, close any open card and the search.
    useEffect(
        () =>
            api.onPopupShown(() => {
                setDay(startOfDay(new Date()));
                setOpen(null);
                closeSearch();
            }),
        [closeSearch],
    );

    useEffect(
        () =>
            api.onPaletteRequested(() => {
                setOpen(null);
                closeSearch();
                setPalette(true);
            }),
        [closeSearch],
    );

    // Shows one meeting: its day, and its card on top.
    const showEvent = useCallback((e: CalendarEvent) => {
        setDay(startOfDay(new Date(e.start)));
        setOpen(e);
    }, []);

    // A notification about a meeting was clicked: show that meeting.
    const { events } = snap;
    if (snap.accounts && open && !events.some((event) => event.id === open.id)) setOpen(null);
    useEffect(
        () =>
            api.onOpenEvent((id) => {
                const e = events.find((x) => x.id === id);
                if (e) showEvent(e);
            }),
        [events, showEvent],
    );

    // Search: Ctrl+F or "/" opens it (also on a Russian layout, by the physical key), Esc closes and clears it.
    // While a card is open the keys belong to the card.
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if (palette) return;
            if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.code === 'KeyK') {
                ev.preventDefault();
                setPalette(true);
                return;
            }
            if (open) return;
            if (ev.key === 'Escape' && searching) {
                ev.preventDefault();
                closeSearch();
                return;
            }
            const plain = !ev.ctrlKey && !ev.metaKey && !ev.altKey;
            const typing =
                ev.target instanceof HTMLElement &&
                (ev.target.tagName === 'INPUT' || ev.target.isContentEditable);
            const find =
                (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && ev.code === 'KeyF';
            const slash =
                plain && !typing && (ev.key === '/' || (ev.code === 'Slash' && !ev.shiftKey));
            if (find || slash) {
                ev.preventDefault();
                if (searching) {
                    searchInput.current?.focus();
                    searchInput.current?.select();
                } else setSearching(true);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, searching, closeSearch, palette]);

    // A card covers the field, so it must not keep the keyboard; back from the card the cursor is in the field again.
    useEffect(() => {
        if (open) searchInput.current?.blur();
        else searchInput.current?.focus();
    }, [open]);

    const toast = useCallback((m: string) => {
        setToastMsg(m);
        setTimeout(() => setToastMsg(null), 2200);
    }, []);

    const join = useCallback((e: CalendarEvent) => {
        const url = joinUrlForActions(e);
        if (url) void api.openUrl(url);
    }, []);

    const results = useMemo(
        () => (searching ? searchEvents(shownEvents, query, now) : []),
        [searching, shownEvents, query, now],
    );
    const activeIndex = Math.min(activeHit, Math.max(0, results.length - 1));
    const dayEvents = useMemo(() => eventsOnDay(shownEvents, day), [shownEvents, day]);
    const allDay = dayEvents.filter((e) => e.isAllDay);
    const invites = useMemo(() => pendingInvitations(shownEvents, now), [shownEvents, now]);
    const isToday = sameDay(day, today);
    const workday = {
        startHour: snap.settings.workdayStartHour,
        endHour: snap.settings.workdayEndHour,
    };
    const freeTime = useFreeTime(snap.settings.showFreeTime, snap.events, day, workday, now);

    const live = activeMeetings(shownEvents, now);
    const next = nextMeetingGroup(shownEvents, now);
    const bannerEvent =
        live.find((e) => joinUrlForActions(e)) ??
        live[0] ??
        next.find((e) => joinUrlForActions(e)) ??
        next[0];

    const { sync } = snap;
    const ago = sync.lastSuccess
        ? Math.floor((now.getTime() - Date.parse(sync.lastSuccess)) / 60_000)
        : undefined;

    return (
        <div className='popup'>
            <div className='popup-head'>
                {searching ? (
                    <SearchBox
                        query={query}
                        onQuery={(q) => {
                            setQuery(q);
                            setActiveHit(0);
                        }}
                        onClose={closeSearch}
                        onStep={(d) =>
                            results.length &&
                            setActiveHit((activeIndex + d + results.length) % results.length)
                        }
                        onEnter={() => results[activeIndex] && showEvent(results[activeIndex])}
                        activeIndex={activeIndex}
                        hasResults={results.length > 0}
                        inputRef={searchInput}
                        t={t}
                    />
                ) : (
                    <React.Fragment>
                        <h1>{t.appName}</h1>
                        <MailButton snap={snap} />
                        {snap.demo && <span className='demo-chip'>{t.demo}</span>}
                        <ToolbarButton
                            label={t.hotkeyPalette}
                            icon='command'
                            onClick={() => setPalette(true)}
                        />
                        <ToolbarButton
                            label={t.search}
                            visible={snap.settings.showSearchButton}
                            icon='search'
                            onClick={() => setSearching(true)}
                        />
                    </React.Fragment>
                )}
                <ToolbarButton
                    label={t.createMeeting}
                    visible={snap.settings.showCreateMeetingButton}
                    icon='plus'
                    onClick={() => {
                        void api.openCreateMeeting();
                    }}
                />
                <ToolbarButton
                    label={t.refresh}
                    visible={snap.settings.showRefreshButton}
                    icon='refresh'
                    onClick={() => {
                        void api.syncNow();
                    }}
                />
                <ToolbarButton
                    label={t.findTime}
                    visible={snap.settings.showFindTimeButton}
                    icon='findTime'
                    onClick={() => {
                        void api.openAvailability();
                    }}
                />
                <ToolbarButton
                    label={t.statsTitle}
                    visible={snap.settings.showStatsButton}
                    icon='chart'
                    onClick={() => {
                        void api.openStats();
                    }}
                />
                <button
                    type='button'
                    className='icon-btn'
                    title={t.settings}
                    aria-label={t.settings}
                    onClick={() => {
                        void api.openSettings();
                    }}
                >
                    <Icon name='gear' size={16} />
                </button>
                <button
                    type='button'
                    className='icon-btn'
                    title={t.close}
                    aria-label={t.close}
                    onClick={() => {
                        void api.closeWindow();
                    }}
                >
                    <Icon name='x' size={16} />
                </button>
            </div>

            {!searching && (
                <div className='datenav'>
                    <button
                        type='button'
                        className='icon-btn'
                        onClick={() => setDay(addDays(day, -1))}
                        aria-label={t.prevDay}
                        title={t.prevDay}
                    >
                        <Icon name='chevL' size={16} />
                    </button>
                    <button
                        type='button'
                        className='title'
                        onClick={() => setDay(today)}
                        title={t.backToToday}
                    >
                        {dayTitle(day, today, t, lang)}
                    </button>
                    <button
                        type='button'
                        className='icon-btn'
                        onClick={() => setDay(addDays(day, 1))}
                        aria-label={t.nextDay}
                        title={t.nextDay}
                    >
                        <Icon name='chevR' size={16} />
                    </button>
                </div>
            )}

            <AccountFilters snap={snap} />
            <div className='popup-body'>
                {snap.updateNotice?.availableVersion && (
                    <UpdateNoticeBanner notice={snap.updateNotice} t={t} onError={toast} />
                )}
                {searching ? (
                    <React.Fragment>
                        <AdvancedSearch events={shownEvents} lang={lang} onOpen={showEvent} />
                        <SearchResults
                            query={query}
                            results={results}
                            activeIndex={activeIndex}
                            now={now}
                            t={t}
                            lang={lang}
                            onOpen={showEvent}
                            onJoin={join}
                        />
                    </React.Fragment>
                ) : (
                    <React.Fragment>
                        {invites.length > 0 && (
                            <div className='invites'>
                                <button
                                    type='button'
                                    className='invites-head'
                                    onClick={() => setInvitesOpen((v) => !v)}
                                    aria-expanded={invitesOpen}
                                >
                                    <Icon name='mail' size={16} color='var(--accent)' />
                                    <span className='grow'>{t.invitations}</span>
                                    <span className='count tnum'>{invites.length}</span>
                                    <Icon name={invitesOpen ? 'chevU' : 'chevD'} size={14} />
                                </button>
                                {invitesOpen &&
                                    invites.slice(0, 6).map((e) => (
                                        <button
                                            type='button'
                                            key={e.id}
                                            className='invite-item'
                                            onClick={() => setOpen(e)}
                                            {...meetingMenuProps(e.id)}
                                        >
                                            <span className='when tnum nowrap'>
                                                {shortDay(e.start, lang)}, {hm(e.start, lang)}
                                            </span>
                                            <span className='grow nowrap'>{displayTitle(e)}</span>
                                            {conflictsOf(e, snap.events).length > 0 && (
                                                <span className='tag-warn'>{t.conflictTag}</span>
                                            )}
                                        </button>
                                    ))}
                            </div>
                        )}

                        <Favorites events={shownEvents} now={now} lang={lang} onOpen={showEvent} />
                        {isToday && <DailyBriefing snap={snap} now={now} />}
                        {bannerEvent && isToday && (
                            <Banner
                                event={bannerEvent}
                                now={now}
                                t={t}
                                lang={lang}
                                onJoin={join}
                                onOpen={setOpen}
                            />
                        )}

                        <AllDayMeetings
                            key={day.toDateString()}
                            events={allDay}
                            t={t}
                            onOpen={setOpen}
                        />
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
                    </React.Fragment>
                )}

                <div className={`foot${sync.phase === 'error' ? ' err' : ''}`}>
                    <button
                        type='button'
                        className='icon-btn small'
                        title={t.privacyOn}
                        aria-label={t.privacyOn}
                        onClick={() => {
                            void api.setPrivacyMode(true).catch((e) => setToastMsg(ipcMessage(e)));
                        }}
                    >
                        <Icon name='lock' size={14} />
                    </button>
                    <CacheWriteWarning sync={sync} t={t} compact={true} />
                    {sync.phase === 'syncing' && (
                        <React.Fragment>
                            <span className='spin' />
                            <span>{t.syncing}</span>
                        </React.Fragment>
                    )}
                    {sync.phase === 'notConfigured' && (
                        <React.Fragment>
                            <span className='grow'>{t.notConfigured}</span>
                            <button
                                type='button'
                                className='btn compact'
                                onClick={() => {
                                    void api.openSettings();
                                }}
                            >
                                {t.openSettings}
                            </button>
                        </React.Fragment>
                    )}
                    {sync.phase === 'error' && (
                        <React.Fragment>
                            <Icon
                                name={sync.errorKind === 'network' ? 'wifiOff' : 'warning'}
                                size={14}
                            />
                            <span className='grow nowrap' title={sync.error}>
                                {sync.error}
                            </span>
                            {sync.errorKind === 'certificate' && sync.untrustedCert ? (
                                <button
                                    type='button'
                                    className='btn compact'
                                    onClick={() => {
                                        void api
                                            .trustCertificate(
                                                sync.untrustedCert!.fingerprint,
                                                snap.syncAccountId,
                                            )
                                            .catch((error) => toast(ipcMessage(error)));
                                    }}
                                >
                                    {t.trustCert}
                                </button>
                            ) : sync.errorKind === 'auth' ? (
                                <button
                                    type='button'
                                    className='btn compact'
                                    onClick={() => {
                                        void api.openSettings();
                                    }}
                                >
                                    {t.openSettings}
                                </button>
                            ) : (
                                <button
                                    type='button'
                                    className='btn compact'
                                    onClick={() => {
                                        void api.syncNow();
                                    }}
                                >
                                    {t.retry}
                                </button>
                            )}
                        </React.Fragment>
                    )}
                    <button
                        type='button'
                        className='icon-btn small'
                        title={t.calendarExpand}
                        aria-label={t.calendarExpand}
                        onClick={() => {
                            void api
                                .openCalendar({ day: calendarDateValue(day) })
                                .catch((e) => setToastMsg(ipcMessage(e)));
                        }}
                    >
                        <Icon name='expand' size={14} />
                    </button>
                    {(sync.phase === 'ok' || sync.phase === 'idle') && (
                        <React.Fragment>
                            <span className='grow'>
                                {ago === undefined || ago < 1
                                    ? t.syncedJustNow
                                    : t.syncedAgo(duration(ago, t))}
                            </span>
                            <span className='ter'>v{snap.version}</span>
                        </React.Fragment>
                    )}
                </div>
            </div>

            {palette && (
                <CommandPalette
                    snap={snap}
                    now={now}
                    onClose={() => setPalette(false)}
                    onError={toast}
                    onEvent={showEvent}
                />
            )}
            {open && (
                <Detail
                    account={snap.participantGroups.account}
                    onExpand={() => {
                        void api
                            .openCalendar({ day: calendarDateValue(day), eventId: open.id })
                            .catch((e) => setToastMsg(ipcMessage(e)));
                    }}
                    event={
                        shownEvents.find((e) => e.id === open.id) ??
                        snap.events.find((e) => e.id === open.id) ??
                        open
                    }
                    events={snap.events}
                    t={t}
                    lang={lang}
                    onClose={() => setOpen(null)}
                    onJoin={join}
                    toast={toast}
                />
            )}
            {toastMsg && (
                <div className='toast' role='status'>
                    {toastMsg}
                </div>
            )}
        </div>
    );
}

function Banner({
    event,
    now,
    t,
    lang,
    onJoin,
    onOpen,
}: {
    event: CalendarEvent;
    now: Date;
    t: ReturnType<typeof useI18n>['t'];
    lang: ReturnType<typeof useI18n>['lang'];
    onJoin: (e: CalendarEvent) => void;
    onOpen: (e: CalendarEvent) => void;
}) {
    const start = new Date(event.start);
    const end = new Date(event.end);
    const running = start <= now;
    const link = joinUrlForActions(event);
    const untilStart = minutesBetween(now, start);
    const left = minutesBetween(now, end);
    const progress = running
        ? Math.min(
              100,
              Math.max(
                  0,
                  ((now.getTime() - start.getTime()) / (end.getTime() - start.getTime())) * 100,
              ),
          )
        : 0;
    // The Join button appears half an hour ahead and stays while the meeting runs.
    const showJoin = !!link && (running || untilStart <= 30);

    return (
        <div
            className={`banner${running ? ' live' : ''}`}
            style={{ ['--c' as string]: eventColor(event) }}
            {...meetingMenuProps(event.id)}
        >
            <div className='eyebrow'>
                {running || untilStart <= 2 ? (
                    <span className='pulse' />
                ) : (
                    <Icon name='clock' size={13} />
                )}
                <span>
                    {running
                        ? t.goingOn(duration(left, t))
                        : untilStart === 0
                          ? t.startsNow
                          : t.inMinutes(duration(untilStart, t))}
                </span>
            </div>
            <button
                type='button'
                className='name nowrap'
                style={{ display: 'block', textAlign: 'left', width: '100%' }}
                onClick={() => onOpen(event)}
            >
                {displayTitle(event)}
            </button>
            <div className='actions'>
                <span className='sec tnum nowrap grow'>
                    {range(event.start, event.end, lang)}
                    {event.organizer ? ` · ${event.organizer}` : ''}
                </span>
                {showJoin && (
                    <button
                        type='button'
                        className='btn primary'
                        title={urlHost(link)}
                        style={{ background: eventColor(event), color: '#fff' }}
                        onClick={() => onJoin(event)}
                    >
                        <Icon name='video' size={15} />
                        {t.join}
                        {joinHost(event.platform, link) && ` ${joinHost(event.platform, link)}`}
                    </button>
                )}
            </div>
            {running && (
                <div className='progress'>
                    <i style={{ width: `${progress}%` }} />
                </div>
            )}
        </div>
    );
}
