import { useState } from 'react';

import { startOfDay } from '../shared/events';
import { duration, range } from '../shared/format';
import {
    canSuggestFocus,
    focusPrefill,
    focusSlot,
    isoTime,
    workdayOf,
} from '../shared/productivity';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { Icon } from './icons';

/** Minutes a Focus Time block can take; the first is the shortest worth offering. */
const FOCUS_LENGTHS = [30, 60, 90, 120];

export function FocusTime({
    snap,
    day,
    now,
    onError,
    collapsible = false,
}: {
    snap: Snapshot;
    day: Date;
    now: Date;
    onError: (error: string) => void;
    /** Folded under its title, where the card must not take height from the day. */
    collapsible?: boolean;
}) {
    const { t, lang } = useI18n(snap);
    const ru = lang === 'ru';
    const [minutes, setMinutes] = useState(90);
    if (
        day < startOfDay(now) ||
        !canSuggestFocus(day, now, snap.sync, snap.demo, snap.settings.syncIntervalMinutes)
    )
        return null;
    const gap = (length: number) => focusSlot(snap.events, day, workdayOf(snap), now, length);
    // A folded card that would only say "no gap" is not worth its place.
    if (collapsible && !gap(FOCUS_LENGTHS[0])) return null;
    const slot = gap(minutes);
    const picker = (
        <select
            className='field'
            aria-label={ru ? 'Длительность Focus Time' : 'Focus Time duration'}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
        >
            {FOCUS_LENGTHS.map((n) => (
                <option key={n} value={n}>
                    {duration(n, t)}
                </option>
            ))}
        </select>
    );
    const suggestion = (
        <>
            {slot ? (
                <div className='row'>
                    <span className='grow tnum'>
                        {range(isoTime(slot.start), isoTime(slot.end), lang)}
                    </span>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() => {
                            void api
                                .openCreateMeeting(focusPrefill(slot, 'Focus Time'))
                                .catch((e) => onError(ipcMessage(e)));
                        }}
                    >
                        {ru ? 'Забронировать' : 'Reserve'}
                    </button>
                </div>
            ) : (
                <span className='hint'>{ru ? 'Нет подходящего окна' : 'No matching gap'}</span>
            )}
            <span className='hint'>
                {ru
                    ? 'Личная встреча без приглашений. Проверьте время перед сохранением.'
                    : 'Personal appointment, no invitations. Review the time before saving.'}
            </span>
        </>
    );
    return collapsible ? (
        <details className='productivity-card focus-card'>
            <summary>Focus Time</summary>
            <div className='row'>{picker}</div>
            {suggestion}
        </details>
    ) : (
        <section className='productivity-card focus-card'>
            <div className='row'>
                <Icon name='clock' size={15} />
                <strong className='grow'>Focus Time</strong>
                {picker}
            </div>
            {suggestion}
        </section>
    );
}
