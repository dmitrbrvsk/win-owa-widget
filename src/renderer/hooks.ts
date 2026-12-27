import { useEffect, useMemo, useState } from 'react';

import { type Dict, dict, type Lang, resolveLang } from '../shared/i18n';
import { COLORS } from '../shared/meeting-extras';
import { urlHost } from '../shared/meeting-url';
import { type CalendarEvent, type MeetingPlatform, type Snapshot } from '../shared/types';

import { presetColor } from './category-colors';

/** Electron prefixes errors from the main process with "Error invoking remote method '…': Error: "; the person needs only the rest. */
export function ipcMessage(e: unknown): string {
    const raw = e instanceof Error ? e.message : String(e);
    return raw.replace(/^Error invoking remote method '[^']*':\s*(?:[A-Za-z]*Error:\s*)?/, '');
}

/** Re-renders on a timer so countdowns, "now" lines and the tray icon stay current. */
export function useNow(intervalMs = 15_000): Date {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const id = setInterval(() => setNow(new Date()), intervalMs);
        const onVisible = () => setNow(new Date());
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearInterval(id);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [intervalMs]);
    return now;
}

export function useI18n(snap: Snapshot | null): { t: Dict; lang: Lang } {
    const lang = resolveLang(snap?.settings.language ?? 'system');
    return useMemo(() => ({ t: dict(lang), lang }), [lang]);
}

export const PLATFORM_COLOR: Record<MeetingPlatform, string> = {
    teams: 'var(--teams)',
    zoom: 'var(--zoom)',
    webex: 'var(--webex)',
    googleMeet: 'var(--meet)',
    ktalk: 'var(--ktalk)',
    generic: 'var(--generic)',
};

export const eventColor = (e: CalendarEvent) =>
    e.localColor
        ? COLORS[e.localColor]
        : (e.categoryPresets?.map(presetColor).find(Boolean) ??
          e.accountColor ??
          PLATFORM_COLOR[e.platform]);

/**
 * What a Join button adds after "Join": nothing for a link to a known service (Teams, Zoom, Webex,
 * Google Meet, KTalk), and the real host for a link to any other site, so the person sees where it goes.
 */
export function joinHost(platform: MeetingPlatform, link: string | undefined): string {
    return platform === 'generic' ? (urlHost(link) ?? '') : '';
}

/**
 * A button whose action reaches other people asks twice: the first press arms it, and it disarms
 * itself if the second does not follow. `confirmed` is true on that second press of the same key.
 */
export function useConfirmPress() {
    const [armed, setArmed] = useState<string | null>(null);
    useEffect(() => {
        if (!armed) return;
        const timer = setTimeout(() => setArmed(null), 4000);
        return () => clearTimeout(timer);
    }, [armed]);
    const confirmed = (key: string) => {
        const second = armed === key;
        setArmed(second ? null : key);
        return second;
    };
    return { armed, confirmed };
}
