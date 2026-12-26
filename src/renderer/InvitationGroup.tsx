import { type ReactNode } from 'react';

import { displayTitle } from '../shared/events';
import { type Lang } from '../shared/i18n';
import { type CalendarEvent } from '../shared/types';

export function InvitationGroup({
    first,
    count,
    lang,
    children,
}: {
    first: CalendarEvent;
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
            </summary>
            {children}
        </details>
    );
}
