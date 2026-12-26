import { type ReactNode } from 'react';

import { displayTitle } from '../shared/events';
import { type Lang } from '../shared/i18n';
import { type CalendarEvent } from '../shared/types';

import { SeriesConflicts } from './SeriesConflicts';

export function InvitationGroup({
    first,
    events,
    count,
    lang,
    children,
}: {
    first: CalendarEvent;
    events: CalendarEvent[];
    count: number;
    lang: Lang;
    children: ReactNode;
}) {
    if (count < 2) return children;
    return (
        <details className='invitation-series'>
            <summary>
                <strong>
                    {lang === 'ru' ? 'Серия' : 'Series'} ×{count}
                </strong>
                {' · '}
                {displayTitle(first)}
                {first.accountLabel && <span className='hint'> · {first.accountLabel}</span>}
                <br />
                <SeriesConflicts event={first} events={events} lang={lang} compact />
            </summary>
            {children}
        </details>
    );
}
