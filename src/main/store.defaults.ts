// Defaults live apart from store.ts so tests can use them without loading Electron.
import { DEFAULT_HOTKEYS } from '../shared/hotkeys';
import { DEFAULT_POPUP_TOOLBAR } from '../shared/popup-toolbar';
import { type AppSettings } from '../shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
    // No server until the person enters one.
    account: {
        serverUrl: '',
        useWindowsAuth: true,
        username: '',
        hasPassword: false,
    },
    syncIntervalMinutes: 5,
    reminderMinutes: 5,
    workdayStartHour: 8,
    workdayEndHour: 20,
    notifyChanges: true,
    changePanel: false,
    reminderStyle: 'auto',
    reminderSound: 'default',
    reminderPosition: 'bottom-right',
    launchAtLogin: false,
    theme: 'system',
    language: 'system',
    popupSize: 'regular',
    trayMode: 'smart',
    ...DEFAULT_POPUP_TOOLBAR,
    welcomeDone: false,
    privacyMode: false,
    mailEnabled: false,
    mailMarkRead: true,
    mailNotify: true,
    mailTray: true,
    mailSignature: '',
    hotkeys: { ...DEFAULT_HOTKEYS },
    showFreeTime: true,
};
