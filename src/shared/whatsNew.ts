import { type Lang } from './i18n';

/** This preference belongs to the whole profile, independent of automatic update checks. */
export interface WhatsNewState {
    enabled: boolean;
    /** Highest version run. A rollback must not re-arm older cards. */
    latest: string;
    pending: boolean;
}

export interface NewsBlock {
    kind: 'item' | 'paragraph' | 'heading';
    text: string;
}

export type NewsEntry = { version: string } & Record<
    Lang,
    { highlights: string[]; changes: NewsBlock[] }
>;

export const NEWS_IPC = {
    dismissWhatsNew: 'owa:dismissWhatsNew',
    setWhatsNew: 'owa:setWhatsNew',
};

export interface WhatsNewApi {
    dismissWhatsNew(version: string): Promise<void>;
    setWhatsNew(enabled: boolean): Promise<void>;
}

export function releaseVersion(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.length <= 128 &&
        /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(
            value,
        )
    );
}

// Compare the numeric core first. A final release follows all its prereleases.
export function compareVersions(a: string, b: string): number {
    const core = (value: string) => value.split('-', 1)[0].split('.').map(Number);
    const left = core(a);
    const right = core(b);
    const difference = left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
    if (difference || a === b) return difference;
    if (!a.includes('-')) return 1;
    if (!b.includes('-')) return -1;
    const ids = (v: string) => v.slice(v.indexOf('-') + 1).split('.');
    const x = ids(a);
    const y = ids(b);
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
        if (x[i] === y[i]) continue;
        const numeric = /^\d+$/.test(x[i]);
        if (numeric !== /^\d+$/.test(y[i])) return numeric ? -1 : 1;
        if (numeric && x[i].length !== y[i].length) return x[i].length - y[i].length;
        return x[i] < y[i] ? -1 : 1;
    }
    return x.length - y.length;
}
