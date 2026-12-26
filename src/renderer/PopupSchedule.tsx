import * as React from 'react';

import { conflictsOf } from '../shared/conflicts';
import { displayTitle, joinUrlForActions, minutesBetween, startOfDay } from '../shared/events';
import { duration, hm, range, shortDay } from '../shared/format';
import { urlHost } from '../shared/meetingUrl';
import { type CalendarEvent } from '../shared/types';

import { AdvancedSearch } from './AdvancedSearch';
import { AllDayMeetings } from './AllDayMeetings';
import { contrast } from './categoryColors';
import { ChangeButton } from './ChangeButton';
import { DaySchedule } from './DaySchedule';
import { FavoriteColleagues } from './FavoriteColleagues';
import { eventColor, joinHost, type useI18n } from './hooks';
import { Icon } from './icons';
import { InvitationGroup } from './InvitationGroup';
import { Favorites } from './MeetingExtras';
import { meetingMenuProps } from './meetingMenu';
import { SearchResults } from './MeetingSearch';
import { DailyBriefing } from './Productivity';
import { UpdateNoticeBanner } from './UpdateCheck';
import { type usePopup } from './usePopup';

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
                        className='btn primary join-btn'
                        title={urlHost(link)}
                        style={{
                            background: eventColor(event),
                            color: contrast(eventColor(event)),
                        }}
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

export function PopupSchedule({
    snap,
    t,
    toast,
    searching,
    shownEvents,
    lang,
    showEvent,
    query,
    results,
    activeIndex,
    now,
    join,
    invites,
    setInvitesOpen,
    invitesOpen,
    setOpen,
    isToday,
    bannerEvent,
    wrapUp,
    setDay,
    day,
    allDay,
    freeTime,
    workday,
    dayEvents,
}: ReturnType<typeof usePopup>['popupSchedule']) {
    const descriptionId = React.useId();
    const next = wrapUp?.next;
    const when = next ? `${shortDay(next.start, lang)} · ${hm(next.start, lang)}` : '';
    return (
        <>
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
                    <ChangeButton snap={snap} now={now} lang={lang} toast={toast} />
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
                                invites.map((group) => (
                                    <InvitationGroup
                                        key={group[0].id}
                                        first={group[0]}
                                        events={snap.events}
                                        count={group.length}
                                        lang={lang}
                                    >
                                        {group.map((e) => (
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
                                                <span className='grow nowrap'>
                                                    {displayTitle(e)}
                                                </span>
                                                {conflictsOf(e, snap.events).length > 0 && (
                                                    <span className='tag-warn'>
                                                        {t.conflictTag}
                                                    </span>
                                                )}
                                            </button>
                                        ))}
                                    </InvitationGroup>
                                ))}
                        </div>
                    )}

                    {!snap.settings.privacyMode && snap.sync.phase !== 'notConfigured' && (
                        <FavoriteColleagues key={snap.participantGroups.account} snap={snap} />
                    )}
                    <Favorites events={shownEvents} now={now} lang={lang} onOpen={showEvent} />
                    {isToday && <DailyBriefing snap={snap} now={now} />}
                    {wrapUp && (
                        <section className='banner'>
                            <div className='eyebrow'>
                                <Icon name='check' size={15} color='var(--ok)' />
                                {lang === 'ru'
                                    ? 'Все встречи на сегодня завершены'
                                    : 'Meetings finished for today'}
                            </div>
                            {next ? (
                                <button
                                    type='button'
                                    className='actions'
                                    style={{ width: '100%', textAlign: 'left', marginTop: 6 }}
                                    aria-label={
                                        lang === 'ru'
                                            ? 'Перейти ко дню следующей встречи'
                                            : 'Go to next meeting day'
                                    }
                                    aria-describedby={`${descriptionId}-title ${descriptionId}-time`}
                                    title={displayTitle(next)}
                                    onClick={() => setDay(startOfDay(new Date(next.start)))}
                                >
                                    <span id={`${descriptionId}-title`} className='grow nowrap'>
                                        {displayTitle(next)}
                                    </span>
                                    <span id={`${descriptionId}-time`} className='tnum'>
                                        {when}
                                    </span>
                                    <Icon name='chevR' size={14} />
                                </button>
                            ) : (
                                <div className='hint'>
                                    {lang === 'ru'
                                        ? 'В загруженном календаре больше нет встреч'
                                        : 'No more meetings in the loaded calendar'}
                                </div>
                            )}
                        </section>
                    )}
                    {!wrapUp && bannerEvent && isToday && (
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
                    <DaySchedule
                        snap={snap}
                        t={t}
                        lang={lang}
                        day={day}
                        now={now}
                        isToday={isToday}
                        freeTime={freeTime}
                        workday={workday}
                        dayEvents={dayEvents}
                        toast={toast}
                        join={join}
                        setOpen={setOpen}
                    />
                </React.Fragment>
            )}
        </>
    );
}
