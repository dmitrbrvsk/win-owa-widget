import { type DragEvent, useEffect, useRef, useState } from 'react';

import { droppedTime, editableTime } from '../shared/calendar-planning';
import { conflictsInRange } from '../shared/conflicts';
import { displayTitle } from '../shared/events';
import { type Span } from '../shared/free-time';
import { type Lang } from '../shared/i18n';
import { formatWhen } from '../shared/meeting-confirm';
import { type CalendarEvent } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';

const DRAG_TYPE = 'application/x-owa-calendar-event';
/** A pointer that moved less than this was a click, not a drag. */
const CLICK_SLOP_PX = 4;
export type TimeProposal = (event: CalendarEvent, span: Span) => void;
export function calendarDragProps(
    event: CalendarEvent,
    day: Date,
    hourPx: number,
    enabled: boolean,
) {
    const movable =
        enabled &&
        editableTime(event) &&
        new Date(event.start).toDateString() === day.toDateString();
    return {
        draggable: movable,
        onDragStart: (drag: DragEvent<HTMLElement>) => {
            if (!movable) {
                drag.preventDefault();
                return;
            }
            const offset = Math.max(
                0,
                ((drag.clientY - drag.currentTarget.getBoundingClientRect().top) * 60) / hourPx,
            );
            drag.dataTransfer.effectAllowed = 'move';
            drag.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ id: event.id, offset }));
        },
    };
}
export function calendarDropProps(
    events: CalendarEvent[],
    day: Date,
    startMin: number,
    hourPx: number,
    onProposal?: TimeProposal,
) {
    return {
        onDragOver: (drag: DragEvent<HTMLElement>) => {
            if (onProposal && drag.dataTransfer.types.includes(DRAG_TYPE)) {
                drag.preventDefault();
                drag.dataTransfer.dropEffect = 'move';
            }
        },
        onDrop: (drag: DragEvent<HTMLElement>) => {
            if (!onProposal) return;
            const text = drag.dataTransfer.getData(DRAG_TYPE);
            if (!text || text.length > 3000) return;
            drag.preventDefault();
            try {
                const value = JSON.parse(text) as {
                    id?: unknown;
                    offset?: unknown;
                };
                const event = events.find((item) => item.id === value.id);
                if (
                    !event ||
                    typeof value.offset !== 'number' ||
                    !Number.isFinite(value.offset) ||
                    value.offset < 0 ||
                    value.offset > 1440
                )
                    return;
                const minute =
                    startMin +
                    ((drag.clientY - drag.currentTarget.getBoundingClientRect().top) * 60) /
                        hourPx -
                    value.offset;
                const span = droppedTime(event, day, minute);
                if (span && span.start !== Date.parse(event.start)) onProposal(event, span);
            } catch {
                /* Foreign drag data is ignored. */
            }
        },
    };
}
export function ResizeHandle({
    event,
    hourPx,
    onProposal,
    onOpen,
    short = false,
    lang,
    style,
}: {
    event: CalendarEvent;
    hourPx: number;
    onProposal: TimeProposal;
    /** A press without a drag: the handle covers part of the meeting, which must stay clickable. */
    onOpen?: (event: CalendarEvent) => void;
    short?: boolean;
    lang: Lang;
    style?: React.CSSProperties;
}) {
    const pointer = useRef<{ id: number; y: number } | null>(null);
    const [delta, setDelta] = useState(0);
    if (!editableTime(event)) return null;
    const label =
        lang === 'ru'
            ? 'Изменить длительность: потяните или нажмите стрелку вверх/вниз'
            : 'Resize: drag or press Up/Down';
    const grip = short ? null : '⋯';
    const deltaText = delta > 0 ? `+${delta}` : String(delta);
    const propose = (change: number) => {
        const start = Date.parse(event.start);
        const end = Date.parse(event.end) + change * 60_000;
        if (change && end - start >= 15 * 60_000 && end - start < 86_400_000)
            onProposal(event, { start, end });
    };
    return (
        <button
            type='button'
            className={`calendar-resize-handle${short ? ' short' : ''}`}
            style={style}
            aria-label={`${label}: ${displayTitle(event)}`}
            title={label}
            onClick={(click) => click.stopPropagation()}
            onKeyDown={(key) => {
                if (key.key === 'Escape') {
                    pointer.current = null;
                    setDelta(0);
                }
                if (key.key === 'ArrowUp' || key.key === 'ArrowDown') {
                    key.preventDefault();
                    key.stopPropagation();
                    propose(key.key === 'ArrowUp' ? -15 : 15);
                }
            }}
            onPointerDown={(down) => {
                if (down.button !== 0) return;
                down.preventDefault();
                down.stopPropagation();
                pointer.current = { id: down.pointerId, y: down.clientY };
                down.currentTarget.setPointerCapture(down.pointerId);
            }}
            onPointerMove={(move) => {
                const active = pointer.current;
                if (active?.id === move.pointerId)
                    setDelta(Math.round(((move.clientY - active.y) * 60) / hourPx / 15) * 15);
            }}
            onPointerUp={(up) => {
                const active = pointer.current;
                pointer.current = null;
                setDelta(0);
                if (active?.id !== up.pointerId) return;
                up.currentTarget.releasePointerCapture(up.pointerId);
                if (Math.abs(up.clientY - active.y) < CLICK_SLOP_PX) {
                    onOpen?.(event);
                    return;
                }
                propose(Math.round(((up.clientY - active.y) * 60) / hourPx / 15) * 15);
            }}
            onPointerCancel={() => {
                pointer.current = null;
                setDelta(0);
            }}
        >
            {delta ? <span className='resize-delta'>{deltaText}</span> : grip}
        </button>
    );
}
export function ReschedulePreview({
    event,
    span,
    events,
    lang,
    onClose,
}: {
    event: CalendarEvent;
    span: Span;
    events: CalendarEvent[];
    lang: Lang;
    onClose: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const lock = useRef(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const conflicts = conflictsInRange(new Date(span.start), new Date(span.end), events, event.id);
    const current = events.find((item) => item.id === event.id);
    const stale = !sameMeetingVersion(current, event);
    const ru = lang === 'ru';
    useEffect(() => {
        dialog.current?.showModal();
    }, []);
    const save = async () => {
        if (lock.current || stale) return;
        lock.current = true;
        setBusy(true);
        try {
            await api.rescheduleMeeting({
                id: event.id,
                start: new Date(span.start).toISOString(),
                end: new Date(span.end).toISOString(),
                expectedChangeKey: event.changeKey!,
            });
            onClose();
        } catch (cause) {
            setError(ipcMessage(cause));
        } finally {
            lock.current = false;
            setBusy(false);
        }
    };
    return (
        <dialog
            ref={dialog}
            className='planning-dialog'
            aria-label={ru ? 'Перенос встречи' : 'Reschedule meeting'}
            onCancel={(cancel) => {
                if (busy) cancel.preventDefault();
                else onClose();
            }}
        >
            <h2>{displayTitle(event)}</h2>
            {event.accountLabel && <p>{event.accountLabel}</p>}
            <p>
                {ru ? 'Было' : 'Was'}: {formatWhen(event.start, event.end, lang)}
            </p>
            <p>
                {ru ? 'Станет' : 'Becomes'}:{' '}
                {formatWhen(
                    new Date(span.start).toISOString(),
                    new Date(span.end).toISOString(),
                    lang,
                )}
            </p>
            {event.isRecurring && (
                <p>{ru ? 'Изменится только этот повтор.' : 'Only this occurrence will change.'}</p>
            )}
            {!!conflicts.length && (
                <div role='status'>
                    <strong>
                        {ru ? 'Пересечения' : 'Conflicts'}: {conflicts.length}
                    </strong>
                    <ul>
                        {conflicts.slice(0, 5).map((other) => (
                            <li key={other.id}>{displayTitle(other)}</li>
                        ))}
                    </ul>
                </div>
            )}
            {stale && (
                <p role='alert'>
                    {ru
                        ? 'Встреча уже изменилась. Закройте окно и повторите перенос.'
                        : 'The meeting has changed. Close this dialog and try again.'}
                </p>
            )}
            <p className='hint'>
                {ru
                    ? 'Изменение потребует системного подтверждения. Если есть участники, они получат обновление встречи.'
                    : 'A native confirmation is required. If there are attendees, they will receive the meeting update.'}
            </p>
            {error && (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            )}
            <div className='row'>
                <button
                    className='btn primary'
                    type='button'
                    disabled={busy || stale}
                    onClick={() => {
                        void save();
                    }}
                >
                    {ru ? 'Сохранить перенос' : 'Save new time'}
                </button>
                <button className='btn' type='button' disabled={busy} onClick={onClose}>
                    {ru ? 'Отмена' : 'Cancel'}
                </button>
            </div>
        </dialog>
    );
}

function sameMeetingVersion(current: CalendarEvent | undefined, expected: CalendarEvent): boolean {
    return (
        !!current &&
        current.changeKey === expected.changeKey &&
        current.start === expected.start &&
        current.end === expected.end
    );
}
