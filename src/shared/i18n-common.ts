// Shared strings for the tray, native dialogs and renderer. Screen-specific copy lives in i18n.ts.
import { enAccounts, ruAccounts } from './i18n-accounts';
import { enAvailability, ruAvailability } from './i18n-availability';
import { enCalendar, ruCalendar } from './i18n-calendar';
import { enShortcuts, ruShortcuts } from './i18n-shortcuts';
import { enStats, ruStats } from './i18n-stats';
import { enUpdates, ruUpdates } from './i18n-updates';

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
