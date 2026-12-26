import { type RsvpAction } from './types';

export const MAX_URL = 4096;

export const MAX_CLIPBOARD = 64 * 1024;

export const isObj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v);

export const text = (v: unknown, max: number, fallback = ''): string =>
    typeof v === 'string' ? v.slice(0, max) : fallback;

export const bool = (v: unknown, fallback: boolean): boolean =>
    typeof v === 'boolean' ? v : fallback;

export const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
    list.includes(v as T) ? (v as T) : fallback;

export const intIn = (v: unknown, min: number, max: number, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v)
        ? Math.min(max, Math.max(min, Math.round(v)))
        : fallback;

export const fail = (message: string): never => {
    throw new Error(message);
};

const RSVP: ReadonlySet<RsvpAction> = new Set(['accept', 'tentative', 'decline']);

export function parseRsvpAction(v: unknown): RsvpAction {
    if (!RSVP.has(v as RsvpAction)) throw new Error('Недопустимое действие');
    return v as RsvpAction;
}

export function parseId(v: unknown): string {
    if (typeof v !== 'string' || !v || v.length > 2048)
        throw new Error('Недопустимый идентификатор');
    return v;
}
