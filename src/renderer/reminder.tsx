import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { currentReminder, displayTitle, joinUrlForActions, minutesBetween } from '../shared/events';
import { range } from '../shared/format';
import { urlHost } from '../shared/meeting-url';
import { type ReminderSound } from '../shared/reminder-options';
import { type CalendarEvent, type ReminderPayload, type Snapshot } from '../shared/types';

import { api, isBrowserDemo } from './api';
import { contrast } from './category-colors';
import { eventColor, joinHost, useI18n, useNow } from './hooks';
import { Icon } from './icons';
import { LateNotice } from './late-notice';
import { playReminderSound } from './reminder-sound';

// Privacy mode unmounts the route. Remember just the current batch in this renderer
// until it is replaced or the reminder window closes.
let heard = new Set<string>();

const SNOOZE_MINUTES = 5;

function syncReminderSound(
    payload: ReminderPayload | null | undefined,
    events: CalendarEvent[],
    sound: ReminderSound,
) {
    // An uninitialized renderer can be a remount after leaving privacy mode.
    if (payload === undefined) return;
    const incoming = events
        .filter(
            (e) =>
                payload?.regularIds?.includes(e.id) ??
                !payload?.callAlerts?.some((a) => a.id === e.id),
        )
        .map((e) => JSON.stringify([e.id, e.start]));
    const hasNew = incoming.some((key) => !heard.has(key));
    heard = new Set(incoming);
    if (!hasNew) return;
    void playReminderSound(sound).catch(() => {});
}

export function Reminder({ snap }: { snap: Snapshot }) {
    const { t, lang } = useI18n(snap);
    const now = useNow(5000);
    const [payload, setPayload] = useState<ReminderPayload | null>();
    const root = useRef<HTMLDivElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const demoLocale = isBrowserDemo ? lang : undefined;
    const events = useMemo(
        () => payload?.events.flatMap((e) => currentReminder(e, snap.events) ?? []) ?? [],
        [payload, snap.events],
    );
    const first = events[0];
    const warning = payload?.callAlerts?.find((a) => a.id === first?.id)?.kind;
    useLayoutEffect(() => {
        if (list.current) list.current.scrollTop = 0;
    }, [first?.id, first?.start, warning]);
    useEffect(() => {
        syncReminderSound(payload, events, snap.settings.reminderSound ?? 'default');
    }, [events, payload, snap.settings.reminderSound]);
    useEffect(() => {
        let initial = true;
        const unsubscribe = api.onReminder((next) => {
            initial = false;
            setPayload(next);
        });
        void api.getReminder().then((next) => {
            if (initial) setPayload(next);
        });
        return () => {
            initial = false;
            unsubscribe();
        };
    }, [demoLocale]);
    // The window grows with its content, keeping its configured screen anchor.
    useLayoutEffect(() => {
        const panel = root.current;
        const body = list.current;
        if (!panel || !body) return;
        // The initial window is short. Include the clipped rows in the natural height.
        const height = panel.scrollHeight + Math.max(0, body.scrollHeight - body.clientHeight);
        api.resizePopup(height);
    }, [payload, lang, snap.events, snap.settings.reminderPosition]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') void api.closeWindow();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    if (!payload || !first) return null;
    const until = minutesBetween(now, new Date(first.start));
    // A snooze must not outlast the wait: remind again a minute before the start, not after it.
    const snoozeMinutes =
        until <= 0 || until > SNOOZE_MINUTES ? SNOOZE_MINUTES : Math.max(1, until - 1);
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
            <div className='reminder-list scroll' ref={list}>
                {events.map((e) => (
                    <div
                        className={`item${events.length > 1 ? ' stack' : ''}`}
                        key={e.id}
                        style={{ ['--c' as string]: eventColor(e) }}
                    >
                        <div>
                            {payload.callAlerts?.some(
                                (a) => a.id === e.id && a.kind === 'missing',
                            ) &&
                                !e.joinUrl && (
                                    <strong>
                                        {lang === 'ru'
                                            ? 'Нет ссылки на звонок'
                                            : 'No call link found'}
                                    </strong>
                                )}
                            {payload.callAlerts?.some(
                                (a) => a.id === e.id && a.kind === 'switch',
                            ) && (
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
                        {joinUrlForActions(e) && (
                            <button
                                type='button'
                                className='btn primary join-btn'
                                title={urlHost(joinUrlForActions(e))}
                                style={{
                                    background: eventColor(e),
                                    color: contrast(eventColor(e)),
                                }}
                                onClick={() => join(e)}
                            >
                                <Icon name='video' size={15} />
                                {t.join}
                                {joinHost(e.platform, joinUrlForActions(e)) &&
                                    ` ${joinHost(e.platform, joinUrlForActions(e))}`}
                            </button>
                        )}
                        <button
                            className='btn compact'
                            type='button'
                            onClick={() => {
                                void api
                                    .openCalendar({ eventId: e.id })
                                    .then(() => api.closeWindow());
                            }}
                        >
                            {lang === 'ru' ? 'Подготовиться' : 'Prepare'}
                        </button>
                        <LateNotice event={e} ru={lang === 'ru'} />
                    </div>
                ))}
            </div>
            <div className='btns'>
                <button
                    type='button'
                    className='btn compact'
                    onClick={() => {
                        void api.snoozeReminder(snoozeMinutes);
                    }}
                >
                    {t.snooze(snoozeMinutes)}
                </button>
            </div>
        </div>
    );
}
