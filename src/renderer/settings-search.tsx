import { useEffect, useRef, useState } from 'react';

import { type Lang } from '../shared/i18n';

interface Match {
    target: HTMLElement;
    title: string;
    section: string;
    priority: number;
}

const normalize = (value: string) => value.toLowerCase().replaceAll('ё', 'е').replaceAll('-', ' ');

// Read only static headings and explicitly labelled options, never field values or diagnostics.
function lookup(input: HTMLInputElement) {
    const words = normalize(input.value).split(/\s+/).filter(Boolean);
    const query = words.join(' ');
    const root = input.closest('.settings');
    if (!root || !words.length) return [];
    let heading = '';
    const results: Match[] = [];
    for (const target of root.querySelectorAll<HTMLElement>(
        'h2, h3.setting-group-title, [data-setting]',
    )) {
        const section = target.matches('h2, h3');
        const title = section ? target.textContent.trim() : (target.dataset.setting ?? '');
        if (target.matches('h2')) heading = title;
        const options = Array.from(
            target.querySelectorAll('select option'),
            (option) => option.textContent,
        );
        const label = normalize(title);
        const keywords = normalize([title, target.dataset.keywords, ...options].join(' '));
        const includesAll = (text: string) => words.every((word) => text.includes(word));
        if (!title || !includesAll(`${keywords} ${normalize(heading)}`)) continue;
        const priority =
            label === query
                ? 0
                : includesAll(label)
                  ? 1
                  : !section && includesAll(keywords)
                    ? 2
                    : 3;
        results.push({ target, title, section: section ? '' : heading, priority });
    }
    return results.toSorted((a, b) => a.priority - b.priority);
}

/** Brings a part of the page into view and hands it the keyboard. */
export function reveal(target: HTMLElement, block: ScrollLogicalPosition) {
    if (!target.isConnected) return;
    const details = target.closest('details');
    if (details) details.open = true;
    if (target.tabIndex < 0) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block });
}

export function SettingsSearch({ lang }: { lang: Lang }) {
    const field = useRef<HTMLInputElement>(null);
    const [results, setResults] = useState<Match[]>([]);
    const [query, setQuery] = useState('');
    const ru = lang === 'ru';
    const title = ru ? 'Поиск по настройкам' : 'Search settings';
    const clear = () => {
        setResults([]);
        setQuery('');
    };
    useEffect(() => {
        const find = (e: KeyboardEvent) => {
            if (
                !e.ctrlKey ||
                e.altKey ||
                e.defaultPrevented ||
                (e.target instanceof Element && e.target.matches('.hotkey.rec'))
            )
                return;
            if (e.code !== 'KeyF' && e.key.toLowerCase() !== 'f') return;
            e.preventDefault();
            field.current?.focus();
            field.current?.select();
        };
        window.addEventListener('keydown', find);
        return () => window.removeEventListener('keydown', find);
    }, []);
    const escape = (e: React.KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        clear();
        field.current?.focus();
    };
    return (
        <div className='settings-finder'>
            <input
                ref={field}
                type='search'
                className='field'
                autoComplete='off'
                placeholder={`${title}  ·  Ctrl+F`}
                aria-label={title}
                value={query}
                onChange={(e) => {
                    setQuery(e.currentTarget.value);
                    setResults(lookup(e.currentTarget));
                }}
                onKeyDown={(e) => {
                    escape(e);
                    if (e.key === 'Enter' && results.length) {
                        e.preventDefault();
                        reveal(results[0].target, 'center');
                        clear();
                    }
                }}
            />
            {query.trim() && (
                <nav aria-label={title} className='settings-matches scroll'>
                    {!results.length && (
                        <div role='status'>{ru ? 'Ничего не найдено' : 'No settings found'}</div>
                    )}
                    {results.map((result) => (
                        <button
                            key={`${result.section}/${result.title}`}
                            onKeyDown={escape}
                            type='button'
                            onClick={() => {
                                reveal(result.target, 'center');
                                clear();
                            }}
                        >
                            {result.title}
                            {result.section && <span className='hint'>{result.section}</span>}
                        </button>
                    ))}
                </nav>
            )}
        </div>
    );
}
