import { useState } from 'react';

import { attendsCall } from '../shared/call-alerts';
import { activeMeetings, joinUrlForActions, nextMeetingGroup } from '../shared/events';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, joinHost, useI18n, useNow } from './hooks';

function timer(seconds: number) {
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map((n) => String(n).padStart(2, '0'))
        .join(':');
}

export function MiniWidget({ snap }: { snap: Snapshot }) {
    const { lang, t } = useI18n(snap);
    const ru = lang === 'ru';
    const now = useNow(1000);
    const [error, setError] = useState('');
    const { next, current, hidden, seconds, target, many, url, host, group } = miniState(snap, now);
    const open = () => {
        void api.openCalendar(!hidden && !many && next ? { eventId: next.id } : undefined);
    };
    const { heading, choice, joinNext, caption } = miniText(
        ru,
        next,
        current,
        hidden,
        group.length,
    );
    return (
        <div className='mini-widget'>
            <div className='mini-drag'>
                <span className='nowrap'>
                    {current ? (
                        <Current event={current} now={now} ru={ru} hidden={hidden} />
                    ) : (
                        heading
                    )}
                </span>
                <button
                    type='button'
                    className='icon-btn'
                    aria-label={ru ? 'Закрыть' : 'Close'}
                    onClick={() => {
                        void api.hideMini().catch(() => api.closeWindow());
                    }}
                >
                    ×
                </button>
            </div>
            <button type='button' className='mini-open' onClick={open}>
                <strong>{next ? timer(seconds) : '—'}</strong>
                <span className='nowrap'>{caption}</span>
            </button>
            {url ? (
                <button
                    className='btn compact primary nowrap'
                    type='button'
                    title={host || undefined}
                    onClick={() => {
                        setError('');
                        void api.openUrl(url).catch((e) => setError(ipcMessage(e)));
                    }}
                >
                    {target === next ? joinNext : t.join}
                    {host ? ` · ${host}` : ''}
                </button>
            ) : (
                <button className='btn compact' type='button' onClick={open}>
                    {many && !hidden ? choice : t.calendarTitle}
                </button>
            )}
            {error && !hidden && (
                <div role='alert' className='hint nowrap' title={error}>
                    {error}
                </div>
            )}
        </div>
    );
}

function miniState(snap: Snapshot, now: Date) {
    const meetings = snap.events.filter(attendsCall);
    const active = activeMeetings(meetings, now);
    const group = nextMeetingGroup(meetings, now);
    const next = group[0];
    const current = active[0];
    const hidden = snap.settings.privacyMode || snap.extraPreferences?.profile === 'presentation';
    const seconds = next ? Math.ceil((Date.parse(next.start) - now.getTime()) / 1000) : Infinity;
    const target = seconds <= 600 ? next : current;
    const many = (target === next ? group.length : active.length) > 1;
    const url = target && !many && !hidden && joinUrlForActions(target);
    const host = url && joinHost(target.platform, url);
    return { next, current, hidden, seconds, target, many, url, host, group };
}
function Current({
    event,
    now,
    ru,
    hidden,
}: {
    event: Snapshot['events'][number];
    now: Date;
    ru: boolean;
    hidden: boolean;
}) {
    return (
        <>
            {ru ? 'Сейчас' : 'Now'} ·{' '}
            {timer(Math.ceil((Date.parse(event.end) - now.getTime()) / 1000))}{' '}
            {!hidden && event.title}
        </>
    );
}

function miniText(
    ru: boolean,
    next: Snapshot['events'][number] | undefined,
    current: Snapshot['events'][number] | undefined,
    hidden: boolean,
    count: number,
) {
    const heading = ru ? 'Следующая встреча' : 'Next meeting';
    const label = ru ? 'Далее · ' : 'Next · ';
    const name = hidden ? (ru ? 'Встреча' : 'Meeting') : next?.title;
    const empty = ru ? 'Нет предстоящих встреч' : 'No upcoming meetings';
    const choice = ru ? 'Выбрать встречу' : 'Choose meeting';
    const joinNext = ru ? 'На следующий звонок' : 'Join next call';
    const caption = next
        ? (current ? label : '') + name + (count > 1 ? ` +${count - 1}` : '')
        : empty;
    return { heading, choice, joinNext, caption };
}
