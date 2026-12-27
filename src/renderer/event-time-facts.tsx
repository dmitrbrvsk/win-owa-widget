import * as React from 'react';

import { isEffectivelyCancelled } from '../shared/events';
import { duration, range, shortDay } from '../shared/format';
import { type Dict, type Lang } from '../shared/i18n';
import { allDayWhen, showAsLabel } from '../shared/meeting-options';
import { type CalendarEvent } from '../shared/types';

import { Icon } from './icons';

interface Props {
    event: CalendarEvent;
    lang: Lang;
}
export function EventOptionsHint({ event, lang }: Props) {
    return (
        <div className='hint'>
            {event.isAllDay ? (lang === 'ru' ? 'Весь день · ' : 'All day · ') : ''}
            {showAsLabel(event.showAs, lang)}
            {event.isPrivate
                ? lang === 'ru'
                    ? ' · Личное в Exchange'
                    : ' · Private in Exchange'
                : ''}
        </div>
    );
}
export function EventTimeFacts({ event, t, lang }: Props & { t: Dict }) {
    const minutes = Math.round((Date.parse(event.end) - Date.parse(event.start)) / 60_000);
    const cancelled = isEffectivelyCancelled(event);
    return (
        <React.Fragment>
            <Icon name='clock' size={16} color='var(--fg2)' />
            <div>
                <span className='tnum'>
                    {event.isAllDay
                        ? allDayWhen(event.start, event.end, lang)
                        : `${shortDay(event.start, lang)}, ${range(event.start, event.end, lang)}`}
                </span>
                {!event.isAllDay && <span className='sec'> · {duration(minutes, t)}</span>}
                {cancelled && <span style={{ color: 'var(--danger)' }}> · {t.cancelled}</span>}
                {event.isRecurring && (
                    <div className='sec recurrence'>
                        <Icon name='repeat' size={12} />
                        {t.recurring}
                    </div>
                )}
            </div>
        </React.Fragment>
    );
}
