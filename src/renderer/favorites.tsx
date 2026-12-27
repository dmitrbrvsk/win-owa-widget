import { isEffectivelyCancelled } from '../shared/events';
import { type Lang } from '../shared/i18n';
import { type CalendarEvent } from '../shared/types';

export function Favorites({
    events,
    now,
    lang,
    onOpen,
}: {
    events: CalendarEvent[];
    now: Date;
    lang: Lang;
    onOpen: (event: CalendarEvent) => void;
}) {
    const favorites = events
        .filter(
            (e) => e.favorite && !isEffectivelyCancelled(e) && Date.parse(e.end) > now.getTime(),
        )
        .toSorted((a, b) => a.start.localeCompare(b.start));
    if (!favorites.length) return null;
    return (
        <div className='extra-panel'>
            <div className='section-title'>★ {lang === 'ru' ? 'Избранное' : 'Favorites'}</div>
            {favorites.map((e) => (
                <button
                    className='btn extra-favorite'
                    type='button'
                    key={e.id}
                    onClick={() => onOpen(e)}
                >
                    {new Date(e.start).toLocaleString(lang, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                    })}{' '}
                    · {e.title}
                </button>
            ))}
        </div>
    );
}
