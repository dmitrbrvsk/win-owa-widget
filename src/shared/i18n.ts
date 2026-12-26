import { dict as common, type Lang } from './i18nCommon';
import { enMeetings, ruMeetings } from './i18nMeetings';
import { enSettings, ruSettings } from './i18nSettings';
import { enWelcome, ruWelcome } from './i18nWelcome';
import { type LanguagePref } from './types';

const ru = { ...common('ru'), ...ruSettings, ...ruMeetings, ...ruWelcome };
type Dict = typeof ru;
const en: Dict = { ...common('en'), ...enSettings, ...enMeetings, ...enWelcome };

export type { Lang };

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
