import * as React from 'react';

import { isEffectivelyCancelled } from '../shared/events';
import { type ResponseType, type RsvpAction } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';
import { ReplyPanel } from './ReplyPanel';
import { type useEventDetail } from './useEventDetail';

export function MeetingActions({
    event,
    busy,
    toast,
    lang,
    t,
    callOff,
    canRespond,
    respond,
    reply,
    setReply,
    events,
}: ReturnType<typeof useEventDetail>['meetingActions']) {
    const respBtn = (action: RsvpAction, label: string, state: ResponseType) => (
        <button
            type='button'
            className={`btn${event.responseType === state ? ' on' : ''}`}
            disabled={busy}
            onClick={() => {
                void respond(action);
            }}
        >
            {event.responseType === state && <Icon name='check' size={14} />}
            {label}
        </button>
    );

    return (
        <>
            {/* Only the organizer can change or call a meeting off, and only one that is still standing;
            both ask in a Windows dialog first, because both put mail in other people's mailboxes. */}
            {event.isOrganizer && !isEffectivelyCancelled(event) && (
                <div className='row' style={{ gap: 6, marginBottom: 10 }}>
                    <button
                        type='button'
                        className='btn'
                        disabled={busy}
                        onClick={() => {
                            void api.openEditMeeting(event.id).catch((e) => toast(ipcMessage(e)));
                        }}
                    >
                        <Icon name='pencil' size={15} />
                        {event.isRecurring
                            ? lang === 'ru'
                                ? 'Изменить этот повтор'
                                : 'Edit this occurrence'
                            : t.editMeeting}
                    </button>
                    <button
                        type='button'
                        className='btn danger'
                        disabled={busy}
                        onClick={() => {
                            void callOff();
                        }}
                    >
                        <Icon name='x' size={15} />
                        {t.cancelMeeting}
                    </button>
                </div>
            )}
            {canRespond && (
                <React.Fragment>
                    <div className='section-title' style={{ marginTop: 4 }}>
                        {t.yourAnswer}
                    </div>
                    <div className='rsvp'>
                        {respBtn('accept', t.accept, 'accepted')}
                        {respBtn('tentative', t.tentative, 'tentative')}
                        {respBtn('decline', t.decline, 'declined')}
                    </div>
                    {!reply && (
                        <div className='row' style={{ gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
                            <button
                                type='button'
                                className='btn compact'
                                disabled={busy}
                                onClick={() => setReply('comment')}
                            >
                                <Icon name='mail' size={14} />
                                {t.replyWithComment}
                            </button>
                            <button
                                type='button'
                                className='btn compact'
                                disabled={busy}
                                onClick={() => setReply('propose')}
                            >
                                <Icon name='clock' size={14} />
                                {t.proposeTime}
                            </button>
                        </div>
                    )}
                    {reply && (
                        <ReplyPanel
                            event={event}
                            events={events}
                            mode={reply}
                            t={t}
                            lang={lang}
                            onClose={() => setReply(null)}
                            toast={toast}
                        />
                    )}
                </React.Fragment>
            )}
        </>
    );
}
