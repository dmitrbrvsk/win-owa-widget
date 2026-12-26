import { useMemo, useState } from 'react';

import { seriesConflicts } from '../shared/conflicts';
import { displayTitle } from '../shared/events';
import { hm, shortDay } from '../shared/format';
import { type Lang } from '../shared/i18n';
import { invitationIndex } from '../shared/invitation-index';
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
    const index = useMemo(() => invitationIndex(events), [events]);
    const summary = index.summary(event, now);
    if (!summary) return null;
    const count = <SeriesCount lang={lang} {...summary} />;
    if (compact || !summary.conflicts) return count;
    return (
        <ConflictDetails key={event.id} event={event} events={events} lang={lang} now={now}>
            {count}
        </ConflictDetails>
    );
}

function ConflictDetails({
    event,
    events,
    lang,
    now,
    children,
}: {
    event: CalendarEvent;
    events: CalendarEvent[];
    lang: Lang;
    now: Date;
    children: React.ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const collisions = useMemo(
        () => (open ? seriesConflicts(event, events, now)?.collisions : undefined),
        [open, event, events, now],
    );
    return (
        <details className='invitation-series' onToggle={(e) => setOpen(e.currentTarget.open)}>
            <summary>{children}</summary>
            {collisions?.map((row) => (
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
