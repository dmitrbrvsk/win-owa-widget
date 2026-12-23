import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { displayTitle, joinUrlForActions, minutesBetween } from '../shared/events';
import { range } from '../shared/format';
import { urlHost } from '../shared/meetingUrl';
import { type CalendarEvent, type ReminderPayload, type Snapshot } from '../shared/types';

import { api, isBrowserDemo } from './api';
import { contrast } from './categoryColors';
import { eventColor, joinHost, useI18n, useNow } from './hooks';
import { Icon } from './icons';
import { LateNotice } from './LateNotice';

export function Reminder({ snap }: { snap: Snapshot }) {
    const { t, lang } = useI18n(snap);
    const now = useNow(5000);
    const [payload, setPayload] = useState<ReminderPayload | null>(null);
    const root = useRef<HTMLDivElement>(null);
    const demoLocale = isBrowserDemo ? lang : undefined;
    useEffect(() => {
        let alive = true;
        void api.getReminder().then((next) => {
            if (alive) setPayload(next);
        });
        const unsubscribe = api.onReminder(setPayload);
        return () => {
            alive = false;
            unsubscribe();
        };
    }, [demoLocale]);
    // The window grows with its content, bottom edge pinned above the taskbar.
    useLayoutEffect(() => {
        if (root.current) api.resizePopup(root.current.scrollHeight);
    }, [payload]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') void api.closeWindow();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    if (!payload) return null;
    const events = payload.events.flatMap((event) => {
        const current = snap.events.find((e) => e.id === event.id);
        if (current && current.start !== event.start) return [];
        return [current ?? event];
    });
    const first = events[0];
    if (!first) return null;
    const until = minutesBetween(now, new Date(first.start));
    const join = (e: CalendarEvent) => {
        const url = joinUrlForActions(e);
        if (url) void api.openUrl(url).then(() => api.closeWindow());
    };
    return (
        <div className='reminder' ref={root} role='alertdialog' aria-label={t.reminderTitle(until)}>
            <div className='reminder-head'>
                <Icon name='bell' size={16} color='var(--accent)' />
                <span className='grow'>
                    {events.length > 1
                        ? `${t.reminderTitle(until)} · ${t.reminderMany(events.length)}`
                        : t.reminderTitle(until)}
                </span>
                <button
                    type='button'
                    className='icon-btn small'
                    onClick={() => {
                        void api.closeWindow();
                    }}
                    aria-label={t.dismiss}
                    title={t.dismiss}
                >
                    <Icon name='x' size={14} />
                </button>
            </div>
            {events.map((e) => (
                <div
                    className={`item${events.length > 1 ? ' stack' : ''}`}
                    key={e.id}
                    style={{ ['--c' as string]: eventColor(e) }}
                >
                    <div>
                        {payload.callAlerts?.some((a) => a.id === e.id && a.kind === 'missing') &&
                            !e.joinUrl && (
                                <strong>
                                    {lang === 'ru' ? 'Нет ссылки на звонок' : 'No call link found'}
                                </strong>
                            )}
                        {payload.callAlerts?.some((a) => a.id === e.id && a.kind === 'switch') && (
                            <strong>
                                {lang === 'ru'
                                    ? 'Пора перейти к следующей встрече'
                                    : 'Your next meeting is starting'}
                            </strong>
                        )}
                        <div className='name'>{displayTitle(e)}</div>
                        {e.accountLabel && <div className='hint'>{e.accountLabel}</div>}
                        <div className='sec tnum nowrap'>
                            {range(e.start, e.end, lang)}
                            {e.organizer ? ` · ${e.organizer}` : ''}
                        </div>
                    </div>
                    <button
                        className='btn compact'
                        type='button'
                        onClick={() => {
                            void api.openCalendar({ eventId: e.id }).then(() => api.closeWindow());
                        }}
                    >
                        {lang === 'ru' ? 'Подготовиться' : 'Prepare'}
                    </button>
                    <LateNotice event={e} ru={lang === 'ru'} />
                    {joinUrlForActions(e) && (
                        <button
                            type='button'
                            className='btn primary join-btn'
                            title={urlHost(joinUrlForActions(e))}
                            style={{ background: eventColor(e), color: contrast(eventColor(e)) }}
                            onClick={() => join(e)}
                        >
                            <Icon name='video' size={15} />
                            {t.join}
                            {joinHost(e.platform, joinUrlForActions(e)) &&
                                ` ${joinHost(e.platform, joinUrlForActions(e))}`}
                        </button>
                    )}
                </div>
            ))}
            <div className='btns'>
                <button
                    type='button'
                    className='btn compact'
                    onClick={() => {
                        void api.snoozeReminder(5);
                    }}
                >
                    {t.snooze}
                </button>
            </div>
        </div>
    );
}
