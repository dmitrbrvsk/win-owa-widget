import { app, shell } from 'electron';

import { safeUrl } from '../shared/meetingUrl';

import { runtime } from './appRuntime';

export async function openExternal(url: string) {
    const safe = safeUrl(url);
    if (safe) await shell.openExternal(safe);
}

export function uiLang(): 'ru' | 'en' {
    const pref = runtime.service.settings.language;
    if (pref === 'ru' || pref === 'en') return pref;
    return app.getLocale().toLowerCase().startsWith('ru') ? 'ru' : 'en';
}
