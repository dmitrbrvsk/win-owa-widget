// Shared strings for the tray, native dialogs and renderer. Welcome copy stays in the renderer.
import { enAccounts, ruAccounts } from './i18nAccounts';
import { enAvailability, ruAvailability } from './i18nAvailability';
import { enCalendar, ruCalendar } from './i18nCalendar';
import { enMeetings, ruMeetings } from './i18nMeetings';
import { enSettings, ruSettings } from './i18nSettings';
import { enShortcuts, ruShortcuts } from './i18nShortcuts';
import { enStats, ruStats } from './i18nStats';
import { enUpdates, ruUpdates } from './i18nUpdates';

export type Lang = 'ru' | 'en';

const ru = {
    ...ruShortcuts,
    ...ruUpdates,
    ...ruAccounts,
    ...ruCalendar,
    ...ruSettings,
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
    ...enMeetings,
    ...enAvailability,
    ...enStats,
};

export function dict(lang: Lang): Dict {
    return lang === 'en' ? en : ru;
}

export type { Dict };
