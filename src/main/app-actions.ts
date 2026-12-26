import { app, shell } from 'electron';

import { safeUrl } from '../shared/meeting-url';

import { runtime } from './app-runtime';

export async function openExternal(url: string) {
    const safe = safeUrl(url);
    if (safe) await shell.openExternal(safe);
}

export function uiLang(): 'ru' | 'en' {
    // Before the settings are loaded (the "already running" dialog) only the system language is known.
    const pref = (runtime.service as typeof runtime.service | undefined)?.settings.language;
    if (pref === 'ru' || pref === 'en') return pref;
    return app.getLocale().toLowerCase().startsWith('ru') ? 'ru' : 'en';
}
