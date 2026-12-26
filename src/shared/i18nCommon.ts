// Shared strings for the tray, native dialogs and renderer. Screen-specific copy lives in i18n.ts.
import { enAccounts, ruAccounts } from './i18nAccounts';
import { enAvailability, ruAvailability } from './i18nAvailability';
import { enCalendar, ruCalendar } from './i18nCalendar';
import { enShortcuts, ruShortcuts } from './i18nShortcuts';
import { enStats, ruStats } from './i18nStats';
import { enUpdates, ruUpdates } from './i18nUpdates';

export type Lang = 'ru' | 'en';

const ru = {
    ...ruShortcuts,
    ...ruUpdates,
    ...ruAccounts,
    ...ruCalendar,
    cancel: 'Отмена',
    createMeeting: 'Создать встречу',
    ...ruAvailability,
    ...ruStats,
};

type Dict = typeof ru;

const en: Dict = {
    ...enShortcuts,
    ...enUpdates,
    ...enAccounts,
    ...enCalendar,
    cancel: 'Cancel',
    createMeeting: 'Create meeting',
    ...enAvailability,
    ...enStats,
};

export function dict(lang: Lang): Dict {
    return lang === 'en' ? en : ru;
}

export type { Dict };
