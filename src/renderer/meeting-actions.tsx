import * as React from 'react';

import { isEffectivelyCancelled } from '../shared/events';
import { type ResponseType, type RsvpAction } from '../shared/types';

import { api } from './api';
import { ipcMessage, useConfirmPress } from './hooks';
import { Icon } from './icons';
import { LateNotice } from './late-notice';
import { ReplyPanel } from './reply-panel';
import { type useEventDetail } from './use-event-detail';

type ActionProps = ReturnType<typeof useEventDetail>['meetingActions'];
function RemoveCancelled({
    onClose,
    event,
    events,
    lang,
    toast,
}: Pick<ActionProps, 'event' | 'events' | 'lang' | 'toast' | 'onClose'>) {
    const [removing, setRemoving] = React.useState(false);
    const active = React.useRef(true);
    React.useEffect(() => {
        active.current = true;
        return () => {
            active.current = false;
        };
    }, []);
    const ru = lang === 'ru';
    const remove = async (all: boolean) => {
        setRemoving(true);
        try {
            const result = await api.deleteCancelled(event.id, all);
            if (result?.removed && !result.failed && active.current) onClose();
            if (result)
                toast(
                    (ru ? 'Удалено — ' : 'Removed — ') +
                        result.removed +
                        (result.failed
                            ? (ru ? ' · Не удалось — ' : ' · Failed — ') + result.failed
                            : ''),
                    result.failed ? undefined : 'done',
                );
        } catch (error) {
            toast(ipcMessage(error));
        } finally {
            setRemoving(false);
        }
    };
    return (
        <>
            {event.isCancelled && event.changeKey && (
                <div className='reply-options'>
                    <button
                        type='button'
                        className='btn compact'
                        disabled={removing}
                        onClick={() => {
                            void remove(false);
                        }}
                    >
                        {ru ? 'Удалить из календаря' : 'Remove from calendar'}
                    </button>
                    {events.some(
                        (e) =>
                            e.id !== event.id &&
                            e.accountId === event.accountId &&
                            e.isCancelled &&
                            e.changeKey,
                    ) && (
                        <button
                            type='button'
                            className='btn compact danger'
                            disabled={removing}
                            onClick={() => {
                                void remove(true);
                            }}
                        >
                            {ru ? 'Удалить все отмененные' : 'Remove all cancelled'}
                        </button>
                    )}
                </div>
            )}
        </>
    );
}

export function MeetingActions({
    onClose,
    event,
    busy,
    toast,
    lang,
    t,
    callOff,
    canRespond,
    series,
    setSeries,
    notify,
    setNotify,
    respond,
    reply,
    setReply,
    events,
}: ActionProps) {
    const { armed, confirmed } = useConfirmPress();
    // A refusal reaches the organizer at once and cannot be taken back, so it asks twice.
    const declineKey = series ? 'series' : 'occurrence';
    const respBtn = (action: RsvpAction, label: string, state: ResponseType) => {
        const sure = action === 'decline' && armed === declineKey;
        return (
            <button
                type='button'
                className={`btn${event.responseType === state ? ' on' : ''}${sure ? ' danger' : ''}`}
                disabled={busy || !!reply}
                onClick={() => {
                    if (action !== 'decline' || confirmed(declineKey)) void respond(action);
                }}
            >
                {event.responseType === state && <Icon name='check' size={14} />}
                {sure ? t.declineSure : label}
            </button>
        );
    };

    return (
        <>
            {/* Only the organizer can change or call a meeting off, and only one that is still standing;
            both ask in a Windows dialog first, because both put mail in other people's mailboxes. */}
            {event.isOrganizer && !isEffectivelyCancelled(event) && (
                <div className='action-row'>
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
            <LateNotice key={event.id} event={event} ru={lang === 'ru'} />
            <RemoveCancelled
                onClose={onClose}
                event={event}
                events={events}
                lang={lang}
                toast={toast}
            />
            {canRespond && (
                <React.Fragment>
                    <div className='section-title' style={{ marginTop: 4 }}>
                        {t.yourAnswer}
                    </div>
                    <div className='reply-options'>
                        {event.isRecurring && (
                            <select
                                className='field'
                                aria-label={lang === 'ru' ? 'Ответить на' : 'Reply to'}
                                value={series ? 'series' : 'occurrence'}
                                disabled={busy || !!reply}
                                onChange={(e) => setSeries(e.target.value === 'series')}
                            >
                                <option value='occurrence'>
                                    {lang === 'ru' ? 'Этот повтор' : 'This occurrence'}
                                </option>
                                <option value='series'>
                                    {lang === 'ru' ? 'Вся серия' : 'Entire series'}
                                </option>
                            </select>
                        )}
                        <label>
                            <input
                                type='checkbox'
                                aria-label={
                                    lang === 'ru' ? 'Уведомить организатора' : 'Notify organizer'
                                }
                                checked={notify}
                                disabled={busy || !!reply}
                                onChange={(e) => setNotify(e.target.checked)}
                            />
                            {lang === 'ru' ? 'Уведомить организатора' : 'Notify organizer'}
                        </label>
                    </div>
                    <div className='rsvp'>
                        {respBtn('accept', t.accept, 'accepted')}
                        {respBtn('tentative', t.tentative, 'tentative')}
                        {respBtn('decline', t.decline, 'declined')}
                    </div>
                    {notify && !reply && (
                        <div className='action-row'>
                            <button
                                type='button'
                                className='btn compact'
                                disabled={busy}
                                onClick={() => setReply('comment')}
                            >
                                <Icon name='mail' size={14} />
                                {t.replyWithComment}
                            </button>
                            {!series && (
                                <button
                                    type='button'
                                    className='btn compact'
                                    disabled={busy}
                                    onClick={() => setReply('propose')}
                                >
                                    <Icon name='clock' size={14} />
                                    {t.proposeTime}
                                </button>
                            )}
                        </div>
                    )}
                    {reply && (
                        <ReplyPanel
                            series={series}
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
