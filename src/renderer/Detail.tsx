import * as React from 'react';

import { displayTitle } from '../shared/events';
import { urlHost } from '../shared/meetingUrl';

import { AlternativeTimes } from './AlternativeTimes';
import { api } from './api';
import { contrast, presetColor } from './categoryColors';
import { ConflictNote } from './ConflictNote';
import { EventOptionsHint, EventTimeFacts } from './EventTimeFacts';
import { eventColor, joinHost } from './hooks';
import { Icon } from './icons';
import { InvitationImpact } from './InvitationImpact';
import { MeetingActions } from './MeetingActions';
import { linkify, MeetingDescription } from './MeetingDescription';
import { MeetingExtrasPanel } from './MeetingExtras';
import { MeetingFiles } from './MeetingFiles';
import { meetingMenuProps } from './meetingMenu';
import { MeetingNote } from './MeetingNote';
import { MeetingPreparation } from './MeetingPreparation';
import { SeriesConflicts } from './SeriesConflicts';
import { type Props, useEventDetail } from './useEventDetail';

export function Detail(props: Props) {
    return <EventDetail key={props.event.id} {...props} />;
}

// Each event owns its disclosure, reply and loading state; changing events remounts the card.
function EventDetail(props: Props) {
    const {
        event,
        onClose,
        t,
        cancelled,
        onExpand,
        lang,
        link,
        onJoin,
        clipLink,
        copy,
        clipAll,
        account,
        details,
        toast,
        events,
        meetingActions,
        meetingDescription,
    } = useEventDetail(props);
    return (
        <div className='detail' role='dialog' aria-label={displayTitle(event)}>
            <div className='detail-head' {...meetingMenuProps(event.id)}>
                <button
                    type='button'
                    className='icon-btn'
                    onClick={onClose}
                    aria-label={t.back}
                    title={t.back}
                >
                    <Icon name='chevL' size={18} />
                </button>
                <h2 className={`grow${cancelled ? ' cancelled' : ''}`}>{displayTitle(event)}</h2>
                {onExpand && (
                    <button
                        type='button'
                        className='icon-btn'
                        title={t.calendarExpand}
                        aria-label={t.calendarExpand}
                        onClick={onExpand}
                    >
                        <Icon name='expand' />
                    </button>
                )}
            </div>

            <div className='detail-body scroll'>
                {event.accountLabel && <div className='hint'>{event.accountLabel}</div>}
                {!!event.categoryPresets?.length && (
                    <div className='outlook-categories'>
                        {[...new Set(event.categories)].map((cat) => (
                            <span
                                key={cat}
                                style={{
                                    borderInlineStartColor:
                                        presetColor(
                                            event.categoryPresets?.[event.categories.indexOf(cat)],
                                        ) ?? 'var(--line)',
                                }}
                            >
                                {cat}
                            </span>
                        ))}
                    </div>
                )}
                <EventOptionsHint event={event} lang={lang} />
                <div className='facts'>
                    <EventTimeFacts event={event} t={t} lang={lang} />

                    {event.organizer && (
                        <React.Fragment>
                            <Icon name='person' size={16} color='var(--fg2)' />
                            <div>
                                {event.organizer}{' '}
                                <span className='sec'>· {t.organizer.toLowerCase()}</span>
                            </div>
                        </React.Fragment>
                    )}
                    {event.location && (
                        <React.Fragment>
                            <Icon name='pin' size={16} color='var(--fg2)' />
                            <div>
                                {linkify(event.location, (u) => {
                                    void api.openUrl(u);
                                })}
                            </div>
                        </React.Fragment>
                    )}
                </div>

                <div className='action-row'>
                    {link && (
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
                            <Icon name='video' size={16} />
                            {t.join}
                            {joinHost(event.platform, link) &&
                                ` · ${joinHost(event.platform, link)}`}
                        </button>
                    )}
                    {clipLink && (
                        <button
                            type='button'
                            className='icon-btn'
                            title={t.copyLink}
                            aria-label={t.copyLink}
                            onClick={() => {
                                void copy(clipLink);
                            }}
                        >
                            <Icon name='link' size={16} />
                        </button>
                    )}
                    <button
                        type='button'
                        className='icon-btn'
                        title={t.copyAll}
                        aria-label={t.copyAll}
                        onClick={() => {
                            void copy(clipAll);
                        }}
                    >
                        <Icon name='copy' size={16} />
                    </button>
                </div>

                <MeetingPreparation
                    key={JSON.stringify(['preparation', account, event.id])}
                    event={event}
                    account={account}
                    details={details}
                    lang={lang}
                />
                <MeetingExtrasPanel
                    hours={props.hours}
                    key={JSON.stringify([account, event.id])}
                    account={account}
                    event={event}
                    lang={lang}
                    details={details}
                    toast={toast}
                />
                {event.isRecurring && <SeriesConflicts event={event} events={events} lang={lang} />}
                {props.snap && props.now && !meetingActions.series && (
                    <InvitationImpact
                        event={event}
                        snap={props.snap}
                        ru={lang === 'ru'}
                        details={details}
                        now={props.now}
                    />
                )}
                <ConflictNote event={event} events={events} t={t} lang={lang} toast={toast} />
                {meetingActions.notify && !meetingActions.series && (
                    <AlternativeTimes event={event} events={events} lang={lang} toast={toast} />
                )}

                <MeetingActions {...meetingActions} />

                {details?.attachments?.length ? (
                    <MeetingFiles
                        key={event.changeKey}
                        id={event.id}
                        files={details.attachments}
                        lang={lang}
                    />
                ) : null}
                <MeetingDescription {...meetingDescription} />

                <MeetingNote eventId={event.id} t={t} />
            </div>
        </div>
    );
}
