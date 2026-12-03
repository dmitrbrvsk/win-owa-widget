import { useEffect, useRef, useState } from 'react';

import { type Lang } from '../shared/i18n';
import { filterMeetings, type SearchFilters } from '../shared/meetingExtras';
import { fold } from '../shared/search';
import { type CalendarEvent } from '../shared/types';

import { api } from './api';

const tr = (lang: Lang, ru: string, en: string) => (lang === 'ru' ? ru : en);

export function AdvancedSearch({
    events,
    lang,
    onOpen,
}: {
    events: CalendarEvent[];
    lang: Lang;
    onOpen: (event: CalendarEvent) => void;
}) {
    const [filters, setFilters] = useState<SearchFilters>({
        organizer: '',
        category: '',
        from: '',
        to: '',
        attendee: '',
    });
    const [result, setResult] = useState<{
        events: CalendarEvent[];
        filters: SearchFilters;
        matches: CalendarEvent[];
        message: string;
    } | null>(null);
    const [busy, setBusy] = useState(false);
    const alive = useRef(false);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);
    const current = result?.events === events && result.filters === filters ? result : null;
    const results = current?.matches;
    const message = current?.message;
    const search = async () => {
        setBusy(true);
        const candidates = filterMeetings(events, filters);
        try {
            if (!filters.attendee.trim()) {
                setResult({ events, filters, matches: candidates, message: '' });
                return;
            }
            const checked = candidates.slice(0, 30);
            const matches: CalendarEvent[] = [];
            let failed = 0;
            for (const e of checked) {
                try {
                    if (!alive.current) return;
                    // eslint-disable-next-line no-await-in-loop -- Bound concurrent requests to Exchange to one.
                    const d = await api.getDetails(e.id);
                    if (
                        d.attendees.some((a) =>
                            fold([a.name, a.email].join(' ')).includes(
                                fold(filters.attendee.trim()),
                            ),
                        )
                    )
                        matches.push(e);
                } catch {
                    failed += 1;
                }
            }
            if (alive.current)
                setResult({
                    events,
                    filters,
                    matches,
                    message: tr(
                        lang,
                        `Проверено ${checked.length} из ${candidates.length}; ошибок: ${failed}`,
                        `Checked ${checked.length} of ${candidates.length}; failures: ${failed}`,
                    ),
                });
        } finally {
            if (alive.current) setBusy(false);
        }
    };
    return (
        <details className='extra-panel'>
            <summary>{tr(lang, 'Расширенный поиск', 'Advanced search')}</summary>
            {(['organizer', 'category', 'attendee', 'from', 'to'] as const).map((key, i) => (
                <label key={key}>
                    {tr(
                        lang,
                        ['Организатор', 'Категория', 'Участник', 'С даты', 'По дату'][i],
                        ['Organizer', 'Category', 'Attendee', 'From', 'To'][i],
                    )}
                    <input
                        disabled={busy}
                        type={i >= 3 ? 'date' : 'text'}
                        maxLength={100}
                        value={filters[key]}
                        onChange={(e) => setFilters((f) => ({ ...f, [key]: e.target.value }))}
                    />
                </label>
            ))}
            <button
                type='button'
                className='btn'
                disabled={busy}
                onClick={() => {
                    void search();
                }}
            >
                {busy ? tr(lang, 'Проверка…', 'Checking…') : tr(lang, 'Найти', 'Search')}
            </button>
            <p className='hint'>
                {tr(
                    lang,
                    'По загруженному календарю. Для участников проверяются до 30 встреч за запрос.',
                    'Loaded calendar only. Attendee search checks up to 30 meetings per request.',
                )}
            </p>
            {message && <p role='status'>{message}</p>}
            {results && (
                <div className='extra-history'>
                    {results.length
                        ? results.map((e) => (
                              <button
                                  className='btn extra-favorite'
                                  type='button'
                                  key={e.id}
                                  onClick={() => onOpen(e)}
                              >
                                  {new Date(e.start).toLocaleString(lang)} · {e.title}
                              </button>
                          ))
                        : tr(lang, 'Ничего не найдено', 'No matches')}
                </div>
            )}
        </details>
    );
}
