// Defaults live apart from store.ts so tests can use them without loading Electron.
import { DEFAULT_SERVER_URL } from '../shared/accounts';
import { DEFAULT_HOTKEYS } from '../shared/hotkeys';
import { DEFAULT_POPUP_TOOLBAR } from '../shared/popupToolbar';
import { type AppSettings } from '../shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
    // Prefilled for the team this build is made for; any other server can be typed over it.
    account: {
        serverUrl: DEFAULT_SERVER_URL,
        useWindowsAuth: true,
        username: '',
        hasPassword: false,
    },
    syncIntervalMinutes: 5,
    reminderMinutes: 1,
    workdayStartHour: 8,
    workdayEndHour: 20,
    notifyChanges: true,
    reminderStyle: 'auto',
    launchAtLogin: false,
    theme: 'system',
    language: 'system',
    popupSize: 'regular',
    ...DEFAULT_POPUP_TOOLBAR,
    welcomeDone: false,
    privacyMode: false,
    mailEnabled: false,
    hotkeys: { ...DEFAULT_HOTKEYS },
    showFreeTime: true,
};
