import { safeUrl } from './meeting-url';

export type ConferenceConfig =
    { mode: 'link'; url: string } | { mode: 'ktalk'; space: string; token: string };
export type ConferenceCommand =
    { kind: 'get' | 'use' | 'forget' } | { kind: 'save'; config: ConferenceConfig };
export interface ConferenceView {
    mode: 'link' | 'ktalk';
    target: string;
    url?: string;
}
export function parseConference(value: unknown): ConferenceConfig {
    if (!value || typeof value !== 'object' || !('mode' in value))
        throw new Error('Invalid settings');
    if (value.mode === 'link' && 'url' in value && typeof value.url === 'string') {
        const url = safeUrl(value.url);
        if (!url?.startsWith('https://') || new URL(url).pathname === '/' || url.length > 2048)
            throw new Error('Нужна HTTPS-ссылка на комнату / Enter a meeting URL');
        return { mode: 'link', url };
    }
    if (value.mode !== 'ktalk' || !('space' in value) || !('token' in value))
        throw new Error('Invalid settings');
    if (
        typeof value.space !== 'string' ||
        value.space.length > 100 ||
        !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.ktalk\.ru$/i.test(value.space)
    )
        throw new Error('Укажите домен вида team.ktalk.ru / Expected team.ktalk.ru');
    if (
        typeof value.token !== 'string' ||
        !/^talkusr\.[a-zA-Z0-9._~+/=-]{8,2048}$/.test(value.token)
    )
        throw new Error('Нужен персональный ключ Толка / Enter a personal Talk API key');
    return { mode: 'ktalk', space: value.space.toLowerCase(), token: value.token };
}
export function conferenceView(c: ConferenceConfig): ConferenceView {
    return { mode: c.mode, target: c.mode === 'link' ? c.url : c.space };
}
