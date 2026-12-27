// "Frequent" chips of the "Create meeting" form: the people and places met most, one click each.
// The list comes from this computer only (see FrequentApi); nothing is asked of the server.
import { useEffect, useState } from 'react';

import { emailKey } from '../shared/email';
import { type FrequentSuggestions } from '../shared/frequent';
import { type Dict, type Lang } from '../shared/i18n';
import { type PersonSuggestion } from '../shared/types';

import { api, isBrowserDemo } from './api';
import { Icon } from './icons';

const MAX_PEOPLE_CHIPS = 6;
const MAX_PLACE_CHIPS = 4;

const NONE: FrequentSuggestions = { people: [], places: [] };

/** Asked again whenever the privacy mode is switched off: while it is on, the window holds no names or places. */
export function useFrequent(
    privacy: boolean,
    language?: Lang,
    source?: string,
): FrequentSuggestions {
    const demoLocale = isBrowserDemo ? language : undefined;
    const [frequent, setFrequent] = useState<{ source?: string; value: FrequentSuggestions }>();
    // Dropped as soon as the privacy mode is on, not only hidden.
    if (privacy && frequent) setFrequent(undefined);
    useEffect(() => {
        if (privacy) return;
        let alive = true;
        api.getFrequent()
            .then((f) => {
                if (alive) setFrequent({ source, value: f });
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [privacy, demoLocale, source]);
    return privacy || !frequent || frequent.source !== source ? NONE : frequent.value;
}

export function PeopleChips({
    people,
    taken,
    t,
    onAdd,
}: {
    people: PersonSuggestion[];
    taken: ReadonlySet<string>;
    t: Dict;
    onAdd: (p: PersonSuggestion) => void;
}) {
    const shown = people.filter((p) => !taken.has(emailKey(p.email))).slice(0, MAX_PEOPLE_CHIPS);
    if (!shown.length) return null;
    // Two colleagues may share a name; the address then has to be visible, not only in the tooltip.
    const namesake = (p: PersonSuggestion) => people.some((o) => o !== p && o.name === p.name);
    return (
        <div className='form-row tight'>
            <span className='form-label hint'>{t.frequentLabel}</span>
            <div className='quick-chips'>
                {shown.map((p) => (
                    <button
                        key={p.email}
                        type='button'
                        className='quick-chip'
                        title={`${t.frequentAdd(p.name)} <${p.email}>`}
                        aria-label={t.frequentAdd(p.name)}
                        onClick={() => onAdd(p)}
                    >
                        <Icon name='plus' size={12} />
                        <span className='nowrap'>
                            {namesake(p) ? `${p.name} · ${p.email}` : p.name}
                        </span>
                    </button>
                ))}
            </div>
        </div>
    );
}

export function PlaceChips({
    places,
    location,
    t,
    onPick,
}: {
    places: string[];
    location: string;
    t: Dict;
    onPick: (place: string) => void;
}) {
    if (location.trim() || !places.length) return null;
    return (
        <div className='form-row tight'>
            <span className='form-label hint'>{t.frequentLabel}</span>
            <div className='quick-chips places'>
                {places.slice(0, MAX_PLACE_CHIPS).map((p) => (
                    <button
                        key={p}
                        type='button'
                        className='quick-chip'
                        title={t.frequentPlace(p)}
                        aria-label={t.frequentPlace(p)}
                        onClick={() => onPick(p)}
                    >
                        <Icon name='pin' size={12} />
                        <span className='nowrap'>{p}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}
