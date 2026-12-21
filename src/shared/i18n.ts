// Russian and English strings. Russian is the default; "system" follows the Windows UI language.
import { enAccounts, ruAccounts } from './i18nAccounts';
import { enAvailability, ruAvailability } from './i18nAvailability';
import { enCalendar, ruCalendar } from './i18nCalendar';
import { enMeetings, ruMeetings } from './i18nMeetings';
import { enSettings, ruSettings } from './i18nSettings';
import { enShortcuts, ruShortcuts } from './i18nShortcuts';
import { enStats, ruStats } from './i18nStats';
import { enUpdates, ruUpdates } from './i18nUpdates';
import { enWelcome, ruWelcome } from './i18nWelcome';
import { type LanguagePref } from './types';

const ru = {
    ...ruShortcuts,
    ...ruUpdates,
    ...ruAccounts,
    ...ruCalendar,
    ...ruSettings,
    ...ruWelcome,
    ...ruMeetings,
    ...ruAvailability,
    ...ruStats,
};

type Dict = typeof ru;

const en: Dict = {
    ...enShortcuts,
    ...enUpdates,
    ...enAccounts,
    ...enCalendar,
    ...enSettings,
    ...enWelcome,
    ...enMeetings,
    ...enAvailability,
    ...enStats,
};

export type Lang = 'ru' | 'en';

/** The browser's language when there is a browser (a window); the main process has none and passes its own. */
function systemLanguage(): string {
    const nav = navigator;
    return (nav?.language ?? '').toLowerCase();
}

export function resolveLang(pref: LanguagePref): Lang {
    if (pref === 'ru' || pref === 'en') return pref;
    return systemLanguage().startsWith('en') ? 'en' : 'ru';
}

export function dict(lang: Lang): Dict {
    return lang === 'en' ? en : ru;
}

export type { Dict };
