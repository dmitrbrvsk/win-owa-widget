import { useLayoutEffect, useRef, useState } from 'react';

import { displayTitle, organizedByMe } from '../shared/events';
import { range, shortDay } from '../shared/format';
import { type CalendarEvent } from '../shared/types';
import { declineSelected, myRole } from '../shared/vacation';

import { api } from './api';

type RowInfo = {
    role?: string;
    tasks: Array<{ id: string; text: string }>;
    attempts: number;
    error: boolean;
    version?: string;
};
type Run = (job: () => Promise<string | void>) => void;

const revision = (id: string, version?: string) => JSON.stringify([id, version]);

async function inspect(event: CalendarEvent, owner: string, attempts: number) {
    const row: RowInfo = {
        tasks: [],
        error: false,
        version: event.changeKey,
        attempts: attempts + 1,
    };
    try {
        const { tasks } = await api.getMeetingExtras(owner, event.id);
        row.tasks = tasks.filter((t) => !t.done);
        if (!organizedByMe(event)) row.role = myRole(await api.getDetails(event.id));
    } catch {
        row.error = true;
    }
    return row;
}
export function Meetings({
    meetings,
    owner,
    ru,
    run,
    live,
    busy,
    text,
}: {
    meetings: CalendarEvent[];
    owner: string;
    ru: boolean;
    run: Run;
    live: { current: boolean };
    busy: boolean;
    text: string;
}) {
    const [info, setInfo] = useState(new Map<string, RowInfo>());
    const [versions, setSelected] = useState(new Map<string, string>());
    // A rescheduled invitation must be reviewed again, even if its ID stays the same.
    const selected = new Set(
        meetings
            .filter((e) => e.changeKey && !organizedByMe(e) && versions.get(e.id) === e.changeKey)
            .map((e) => e.id),
    );
    // A native confirmation may stay open through several calendar refreshes.
    const latest = useRef(meetings);
    useLayoutEffect(() => {
        latest.current = meetings;
    }, [meetings]);
    const [done, setDone] = useState(new Set<string>());
    const checked = (e: CalendarEvent) =>
        info.get(e.id)?.version === e.changeKey ? info.get(e.id) : undefined;
    // Only retry on request. Give untouched rows and less frequently tried failures
    // priority so a batch of persistent errors cannot block the rest of the list.
    const pending = meetings
        .map((event) => ({ event, row: checked(event) }))
        .filter(({ row }) => !row || row.error)
        .toSorted((a, b) => (a.row?.attempts ?? 0) - (b.row?.attempts ?? 0))
        .slice(0, 20);
    const review = async () => {
        for (const { event, row } of pending) {
            if (!live.current) return;
            // eslint-disable-next-line no-await-in-loop -- respect Exchange request limits and stop on close
            const result = await inspect(event, owner, row?.attempts ?? 0);
            setInfo((old) => new Map(old).set(event.id, result));
        }
    };
    const decline = async () => {
        await declineSelected(meetings, selected, text, {
            send: async (id, comment, expectedChangeKey) => {
                const current = latest.current.find((e) => e.id === id);
                if (
                    current?.changeKey !== expectedChangeKey ||
                    organizedByMe(current) ||
                    Date.parse(current.end) <= Date.now()
                )
                    throw new Error(
                        ru
                            ? 'Встреча изменилась. Проверьте оставшиеся приглашения.'
                            : 'Meeting changed. Review the remaining invitations.',
                    );
                const result = await api.replyToMeeting({
                    eventId: id,
                    action: 'decline',
                    series: false,
                    comment,
                    expectedChangeKey,
                });
                return result.status === 'replied';
            },
            active: () => live.current,
            done: (id) => {
                // Use the selection captured before confirmation, not the latest snapshot.
                setDone((old) => new Set(old).add(revision(id, versions.get(id))));
                setSelected((old) => {
                    const next = new Map(old);
                    next.delete(id);
                    return next;
                });
            },
        });
    };
    return (
        <div className='schedule-block'>
            <strong>
                {ru ? 'Встречи' : 'Meetings'} · {meetings.length} · {ru ? 'Организую' : 'Hosting'}{' '}
                {meetings.filter(organizedByMe).length}
            </strong>
            {info.size > 0 && (
                <div className='hint'>
                    {ru ? 'Обязательно' : 'Required'}{' '}
                    {meetings.filter((e) => checked(e)?.role === 'required').length} ·{' '}
                    {ru ? 'Необязательно' : 'Optional'}{' '}
                    {meetings.filter((e) => checked(e)?.role === 'optional').length}
                </div>
            )}
            {!!pending.length && (
                <button
                    type='button'
                    className='btn compact'
                    disabled={busy}
                    onClick={() => run(review)}
                >
                    {ru ? 'Проверить роли и задачи' : 'Check roles and tasks'} ({pending.length})
                </button>
            )}
            {meetings.map((event) => (
                <Row
                    key={event.id}
                    info={checked(event)}
                    disabled={busy || done.has(revision(event.id, event.changeKey))}
                    selected={selected.has(event.id)}
                    {...{ event, ru, run }}
                    toggle={() =>
                        setSelected((old) => {
                            const next = new Map(old);
                            if (selected.has(event.id)) next.delete(event.id);
                            else if (event.changeKey) next.set(event.id, event.changeKey);
                            return next;
                        })
                    }
                />
            ))}
            {!!selected.size && (
                <button
                    type='button'
                    className='btn danger'
                    disabled={busy || !text}
                    onClick={() => run(decline)}
                >
                    {ru ? 'Отклонить с сообщением по одной' : 'Decline individually with message'} (
                    {selected.size})
                </button>
            )}
            {!!done.size && (
                <div>
                    {ru ? 'Отказ отправлен' : 'Declined'} · {done.size}
                </div>
            )}
        </div>
    );
}

function Row({
    event,
    info,
    ru,
    selected,
    toggle,
    disabled,
    run,
}: {
    event: CalendarEvent;
    info?: RowInfo;
    ru: boolean;
    selected: boolean;
    toggle: () => void;
    disabled: boolean;
    run: Run;
}) {
    const organizer = organizedByMe(event);
    const lang = ru ? 'ru' : 'en';
    const role =
        info?.role === 'optional'
            ? ru
                ? 'Необязательно'
                : 'Optional'
            : info?.role === 'required'
              ? ru
                  ? 'Обязательно'
                  : 'Required'
              : ru
                ? 'Роль неизвестна'
                : 'Role unknown';
    return (
        <div className='productivity-card'>
            <div className='hint'>
                {shortDay(event.start, lang)} ·{' '}
                {event.isAllDay
                    ? ru
                        ? 'Весь день'
                        : 'All day'
                    : range(event.start, event.end, lang)}
            </div>
            <div>{displayTitle(event)}</div>
            {organizer ? (
                <button
                    type='button'
                    className='btn compact'
                    disabled={disabled || !event.changeKey}
                    onClick={() => run(() => api.openEditMeeting(event.id))}
                >
                    {ru ? 'Перенести…' : 'Reschedule…'}
                </button>
            ) : (
                <label>
                    <input
                        type='checkbox'
                        checked={selected}
                        disabled={disabled || !event.changeKey}
                        onChange={toggle}
                    />{' '}
                    {ru ? 'Отклонить' : 'Decline'} · {role}
                </label>
            )}
            {info?.error && <div>{ru ? 'Не все данные доступны' : 'Details incomplete'}</div>}
            {info?.tasks.map((task) => (
                <div key={task.id}>• {task.text}</div>
            ))}
        </div>
    );
}
