import { useMemo } from 'react';

import { seriesConflicts } from '../shared/conflicts';
import { displayTitle } from '../shared/events';
import { hm, shortDay } from '../shared/format';
import { type Lang } from '../shared/i18n';
import { type CalendarEvent } from '../shared/types';

import { useNow } from './hooks';

export function SeriesConflicts({
    event,
    events,
    lang,
    compact = false,
}: {
    event: CalendarEvent;
    events: CalendarEvent[];
    lang: Lang;
    compact?: boolean;
}) {
    const now = useNow(60_000);
    const summary = useMemo(() => seriesConflicts(event, events, now), [event, events, now]);
    if (!summary) return null;
    const { total, collisions } = summary;
    const count = <SeriesCount lang={lang} conflicts={collisions.length} total={total} />;
    if (compact || !collisions.length) return count;
    return (
        <details className='invitation-series'>
            <summary>{count}</summary>
            {collisions.map((row) => (
                <p key={row.event.id} style={{ overflowWrap: 'anywhere' }}>
                    <strong>
                        {shortDay(row.event.start, lang)}, {hm(row.event.start, lang)}
                    </strong>
                    {' · '}
                    {row.conflicts.map(displayTitle).join(', ')}
                </p>
            ))}
        </details>
    );
}

export function SeriesCount({
    lang,
    conflicts,
    total,
}: {
    lang: Lang;
    conflicts: number;
    total: number;
}) {
    const label =
        lang === 'ru'
            ? `Пересечения в серии: ${conflicts} из ${total} загруженных`
            : `Series conflicts: ${conflicts} of ${total} loaded`;
    return <span className={conflicts ? 'tag-warn' : 'hint'}>{label}</span>;
}
