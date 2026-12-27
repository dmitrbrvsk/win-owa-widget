import { useLayoutEffect, useRef, useState } from 'react';

import { type Lang } from '../shared/i18n';

import { reveal } from './settings-search';

/** The sections of the page, one press away: the list is read from the headings themselves. */
export function SettingsNav({ lang }: { lang: Lang }) {
    const nav = useRef<HTMLElement>(null);
    const [sections, setSections] = useState<HTMLElement[]>([]);
    useLayoutEffect(() => {
        const headings = nav.current?.closest('.settings')?.querySelectorAll<HTMLElement>('h2');
        setSections([...(headings ?? [])]);
    }, [lang]);
    return (
        <nav
            ref={nav}
            className='settings-nav'
            aria-label={lang === 'ru' ? 'Разделы настроек' : 'Settings sections'}
        >
            {sections.map((section) => (
                <button
                    type='button'
                    className='btn compact'
                    key={section.textContent}
                    onClick={() => reveal(section, 'start')}
                >
                    {section.textContent}
                </button>
            ))}
        </nav>
    );
}
