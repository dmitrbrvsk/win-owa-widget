import * as React from 'react';

import { displayTitle, isEffectivelyCancelled, joinUrlForActions } from '../shared/events';
import { range } from '../shared/format';
import { type Dict, type Lang } from '../shared/i18n';
import { type TimelineBlock } from '../shared/timeline';
import { type CalendarEvent } from '../shared/types';

import { calendarDragProps, ResizeHandle, type TimeProposal } from './calendar-drag';
import { eventColor, joinHost } from './hooks';
import { FileMarker, Icon } from './icons';
import { meetingMenuProps } from './meeting-menu';

interface Props {
    block: TimelineBlock;
    onReschedule?: TimeProposal;
    day?: Date;
    hourPx?: number;
    noted: Set<string>;
    t: Dict;
    lang: Lang;
    onOpen: (event: CalendarEvent) => void;
    onJoin: (event: CalendarEvent) => void;
    selectedId?: string | null;
    past: boolean;
    height?: number;
    style?: React.CSSProperties;
    dense?: boolean;
    position?: number;
    total?: number;
}

function meetingClasses({
    block,
    dense,
    selectedId,
    past,
}: Pick<Props, 'block' | 'dense' | 'selectedId' | 'past'>): string {
    const e = block.event;
    return [
        'blk',
        dense ? 'dense-day-row' : '',
        selectedId === e.id ? 'selected' : '',
        past ? 'past' : '',
        isEffectivelyCancelled(e) ? 'cancelled' : '',
        e.responseType === 'tentative' ? 'tentative' : '',
        e.responseType === 'declined' ? 'declined' : '',
        !dense && block.lanes > 1 ? 'compact' : '',
    ]
        .filter(Boolean)
        .join(' ');
}

function meetingLabel(event: CalendarEvent, t: Dict, when: string) {
    return [displayTitle(event), when, event.accountLabel, event.hasAttachments && t.attachments]
        .filter(Boolean)
        .join(', ');
}

function gridTextLayout(height: number) {
    // The grid button has 6px of padding and 15px per text line.
    return { inline: height < 36, wrap: height >= 51 };
}

export function TimelineMeeting({
    block,
    noted,
    t,
    lang,
    onOpen,
    onJoin,
    selectedId,
    past,
    height = 60,
    style,
    dense = false,
    position,
    total,
    onReschedule,
    day,
    hourPx,
}: Props) {
    const editing = timelineEditing({
        block,
        day,
        hourPx,
        onReschedule,
        onOpen,
        dense,
        lang,
        height,
    });
    const e = block.event;
    const when = range(e.start, e.end, lang);
    const link = joinUrlForActions(e);
    // Show an unfamiliar host before opening it, as in the timeline grid.
    const host = joinHost(e.platform, link);
    const joinLabel = host ? `${t.join} · ${host}` : t.join;
    const short = height < 40;
    const { inline, wrap } = dense ? { inline: false, wrap: false } : gridTextLayout(height);
    const title = displayTitle(e);
    return (
        <div
            className={meetingClasses({ block, dense, selectedId, past })}
            style={{ ...style, ['--c' as string]: eventColor(e) }}
            role='listitem'
            aria-posinset={position}
            aria-setsize={total}
            {...meetingMenuProps(e.id)}
        >
            <button
                type='button'
                {...editing.drag}
                className={
                    dense
                        ? 'dense-day-main'
                        : `timeline-meeting-main${inline ? ' timeline-meeting-inline' : ''}`
                }
                onClick={() => onOpen(e)}
                aria-label={meetingLabel(e, t, when)}
                title={dense ? e.accountLabel : [title, e.accountLabel].filter(Boolean).join(' · ')}
            >
                {inline && <span className='m tnum'>{when}</span>}
                <span className={wrap ? 't timeline-meeting-wrap' : 't nowrap'}>
                    <FileMarker show={e.hasAttachments} label={t.attachments} />
                    {title}
                    {noted.has(e.id) && (
                        <span className='note-mark' title={t.noteMarker} aria-label={t.noteMarker}>
                            <Icon name='pencil' size={11} color='currentColor' />
                        </span>
                    )}
                </span>
                {!inline && (
                    <span className='m nowrap tnum'>
                        {when}
                        {host && (
                            <React.Fragment>
                                {' · '}
                                <span className='join-host'>{host}</span>
                            </React.Fragment>
                        )}
                        {!short && e.organizer ? ` · ${e.organizer}` : ''}
                        {e.isOrganizer && !short && (dense || block.lanes === 1) && (
                            <React.Fragment>
                                {' '}
                                <span className='badge'>{t.organizerBadge}</span>
                            </React.Fragment>
                        )}
                    </span>
                )}
            </button>
            {link && (
                <button
                    type='button'
                    className='join-dot'
                    onClick={() => onJoin(e)}
                    title={joinLabel}
                    aria-label={`${joinLabel}: ${displayTitle(e)}`}
                >
                    <Icon name='joinCircle' size={18} color='currentColor' />
                </button>
            )}
            {editing.resize}
        </div>
    );
}

function timelineEditing({
    block,
    day,
    hourPx,
    onReschedule,
    onOpen,
    dense,
    lang,
    height = 60,
}: Pick<
    Props,
    'block' | 'day' | 'hourPx' | 'onReschedule' | 'onOpen' | 'dense' | 'lang' | 'height'
>) {
    if (!day || !hourPx || !onReschedule || dense) return { drag: {}, resize: null };
    return {
        drag: calendarDragProps(block.event, day, hourPx, true),
        resize: (
            <ResizeHandle
                event={block.event}
                hourPx={hourPx}
                onProposal={onReschedule}
                onOpen={onOpen}
                short={gridTextLayout(height).inline}
                lang={lang}
            />
        ),
    };
}
