import { useEffect, useRef, useState } from 'react';

import { calendarDateValue } from '../shared/calendar';
import { addDays } from '../shared/events';
import { range, shortDay } from '../shared/format';
import { canSuggestFocus } from '../shared/productivity';
import { type Snapshot } from '../shared/types';
import {
    returnSlot,
    vacationMeetings,
    vacationRange,
    type VacationReply,
} from '../shared/vacation';

import { api } from './api';
import { ipcMessage } from './hooks';
import { ScheduleDialog } from './schedule-dialog';
import { Meetings } from './vacation-meetings';
import { Notify } from './vacation-notify';

interface Props {
    snap: Snapshot;
    ru: boolean;
    now: Date;
}
export function Vacation({ snap, ru, now }: Props) {
    const [open, setOpen] = useState(false);
    const title = ru ? 'Подготовка к отпуску' : 'Vacation planner';
    if (snap.settings.privacyMode) return null;
    return (
        <>
            <button type='button' className='btn compact' onClick={() => setOpen(true)}>
                {title}
            </button>
            {open && (
                <ScheduleDialog title={title} close={() => setOpen(false)}>
                    <div className='workday-form'>
                        <Dates key={snap.primaryAccountId} snap={snap} ru={ru} now={now} />
                    </div>
                </ScheduleDialog>
            )}
        </>
    );
}
// Keep user input across date edits, even while the range is temporarily invalid.
// Selections and actions in Plan still belong to a single date range.
function useVacationDraft() {
    const [message, setMessage] = useState<string>();
    const [cover, setCover] = useState('');
    const [to, setTo] = useState('');
    const [scheduled, setScheduled] = useState<VacationReply>();
    return { message, setMessage, cover, setCover, to, setTo, scheduled, setScheduled };
}

function Dates({ snap, ru, now }: Props) {
    const draft = useVacationDraft();
    const today = calendarDateValue(now);
    const [first, setFirst] = useState(today);
    const [last, setLast] = useState(today);
    const dates = vacationRange(first, last, now);
    const account = snap.accounts?.find((a) => a.id === snap.primaryAccountId);
    return (
        <>
            <p>
                {ru ? 'Основной календарь' : 'Primary calendar'} ·{' '}
                {account?.label ?? (snap.demo ? 'Demo' : 'OWA')}
            </p>
            <div className='schedule-line'>
                <label>
                    {ru ? 'С' : 'From'}{' '}
                    <input
                        type='date'
                        className='field'
                        min={today}
                        value={first}
                        onChange={(e) => {
                            const next = e.target.value;
                            setFirst(next);
                            if (last < next) setLast(next);
                        }}
                    />
                </label>
                <label>
                    {ru ? 'По включительно' : 'Through'}{' '}
                    <input
                        type='date'
                        className='field'
                        min={first}
                        value={last}
                        onChange={(e) => setLast(e.target.value)}
                    />
                </label>
            </div>
            {dates ? (
                <Plan
                    key={JSON.stringify([first, last])}
                    {...{ snap, ru, now, first, last, draft, ...dates }}
                />
            ) : (
                <p role='alert'>
                    {ru ? 'Проверьте даты, максимум 366 дней.' : 'Check dates, maximum 366 days.'}
                </p>
            )}
        </>
    );
}

type PlanProps = Props & {
    first: string;
    last: string;
    start: Date;
    end: Date;
    draft: ReturnType<typeof useVacationDraft>;
};
type Run = (job: () => Promise<string | void>) => void;

function usePlanActions() {
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const live = useRef(true);
    useEffect(() => {
        live.current = true;
        return () => {
            live.current = false;
        };
    }, []);
    const run: Run = (job) => {
        if (busy) return;
        setBusy(true);
        setNotice('');
        void job()
            .then((text) => setNotice(text || ''))
            .catch((e) => setNotice(ipcMessage(e)))
            .finally(() => setBusy(false));
    };
    return { busy, notice, run, live };
}

function Plan({ snap, ru, now, first, last, start, end, draft }: PlanProps) {
    const { settings, events } = snap;
    const source = snap.primaryAccountId ?? 'demo';
    const own = events.filter((e) => !e.accountId || e.accountId === source);
    const meetings = vacationMeetings(own, start < now ? now : start, end);
    const { busy, notice, run, live } = usePlanActions();
    const { setMessage, cover, setCover, to, setTo } = draft;
    const message =
        draft.message ??
        (ru
            ? `Я в отпуске с ${start.toLocaleDateString('ru-RU')} по ${addDays(end, -1).toLocaleDateString('ru-RU')} включительно. Отвечу после возвращения.`
            : `I am away from ${first} through ${last}.`);
    const text =
        message.trim() +
        (cover.trim() ? `\n${ru ? 'Меня замещает ' : 'Please contact '}${cover.trim()}` : '');
    const fresh = (day: Date) =>
        (snap.accounts?.length ? snap.accounts : [snap.sync]).every((sync) =>
            canSuggestFocus(day, now, sync, snap.demo, settings.syncIntervalMinutes),
        );
    const loaded = fresh(start) && fresh(addDays(end, -1));
    const slot = returnSlot(
        events,
        end,
        { startHour: settings.workdayStartHour, endHour: settings.workdayEndHour },
        fresh,
    );
    const lang = ru ? 'ru' : 'en';
    return (
        <>
            <div className='schedule-block'>
                <button
                    type='button'
                    className='btn'
                    disabled={busy}
                    onClick={() =>
                        run(() =>
                            api.openCreateMeeting({
                                title: ru ? 'Отпуск' : 'Vacation',
                                start: start.toISOString(),
                                end: end.toISOString(),
                                showAs: 'oof',
                                isAllDay: true,
                            }),
                        )
                    }
                >
                    {ru ? 'Создать событие «Нет на работе»' : 'Create out-of-office event'}
                </button>
                <label>
                    {ru ? 'Кто замещает (необязательно)' : 'Covering colleague (optional)'}
                    <input
                        className='field'
                        maxLength={120}
                        value={cover}
                        onChange={(e) => setCover(e.target.value)}
                    />
                </label>
                <label>
                    {ru ? 'Текст сообщения' : 'Message'}
                    <textarea
                        rows={3}
                        className='field'
                        maxLength={800}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                    />
                </label>
            </div>
            <div role='status'>{busy ? (ru ? 'Выполняется…' : 'Working…') : notice}</div>
            {!loaded && (
                <p role='alert'>
                    {ru
                        ? 'Период загружен не полностью или устарел. Показаны только известные встречи. Обновите календарь.'
                        : 'Partial or stale period. Showing loaded meetings only. Refresh calendars.'}
                </p>
            )}
            <Meetings
                {...{ meetings, ru, run, live, busy, text }}
                owner={snap.participantGroups.account}
            />
            <Notify
                {...{ source, first, last, text, ru, run, busy, to, setTo }}
                scheduled={draft.scheduled}
                onScheduled={draft.setScheduled}
            />
            <div className='schedule-block'>
                <strong>{ru ? 'После отпуска' : 'Back at work'}</strong>
                {slot ? (
                    <button
                        type='button'
                        className='btn compact'
                        disabled={busy}
                        onClick={() =>
                            run(() =>
                                api.openCreateMeeting({
                                    ...slot,
                                    title: ru ? 'Разобрать почту' : 'Catch up on mail',
                                    showAs: 'busy',
                                }),
                            )
                        }
                    >
                        {ru ? 'Разобрать почту' : 'Catch up on mail'} · {shortDay(slot.start, lang)}{' '}
                        · {range(slot.start, slot.end, lang)}
                    </button>
                ) : (
                    <p className='hint'>
                        {ru
                            ? 'Нет проверенного окна на час в первый будний день.'
                            : 'No verified one-hour slot on the first weekday back.'}
                    </p>
                )}
            </div>
        </>
    );
}
