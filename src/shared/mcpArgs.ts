// Strict argument parsing shared by the calendar MCP tools. Pure: no Electron, no I/O.
import { parseIsoInstant } from './validate';

export function argumentRecord(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('Invalid MCP arguments');
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null)
        throw new Error('Invalid MCP arguments');
    return value as Record<string, unknown>;
}

export function checkKeys(args: Record<string, unknown>, allowed: readonly string[]) {
    for (const key of Reflect.ownKeys(args)) {
        const descriptor = Object.getOwnPropertyDescriptor(args, key);
        if (
            typeof key !== 'string' ||
            !allowed.includes(key) ||
            !descriptor ||
            !('value' in descriptor)
        )
            throw new Error('Unexpected MCP argument');
    }
}

export function optionalString(
    args: Record<string, unknown>,
    key: string,
    max = 2000,
): string | undefined {
    if (!Object.hasOwn(args, key) || args[key] === undefined || args[key] === null)
        return undefined;
    const value = args[key];
    if (typeof value !== 'string' || value.length > max) throw new Error(`Invalid argument ${key}`);
    return value;
}

export function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
    if (!Object.hasOwn(args, key) || args[key] === undefined || args[key] === null)
        return undefined;
    if (typeof args[key] !== 'boolean') throw new TypeError(`Invalid argument ${key}`);
    return args[key];
}

export function optionalInt(
    args: Record<string, unknown>,
    key: string,
    min: number,
    max: number,
): number | undefined {
    if (!Object.hasOwn(args, key) || args[key] === undefined || args[key] === null)
        return undefined;
    const value = args[key];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
        throw new Error(`Use ${key} between ${min} and ${max}`);
    return value;
}

export function stringList(args: Record<string, unknown>, key: string, maxItems: number): string[] {
    if (!Object.hasOwn(args, key) || args[key] === undefined || args[key] === null) return [];
    const value = args[key];
    if (!Array.isArray(value) || value.length > maxItems)
        throw new Error(`Use at most ${maxItems} items in ${key}`);
    const out: string[] = [];
    for (const item of value) {
        if (typeof item !== 'string' || item.length > 256 || !item.trim())
            throw new Error(`Invalid item in ${key}`);
        out.push(item.trim());
    }
    return out;
}

export interface ParsedPeriod {
    from: number;
    to: number;
    start: string;
    end: string;
}

/** Instant with an explicit offset, or a bare date (YYYY-MM-DD) meaning a local day. */
export function parseBound(value: unknown, label: string, endOfDay = false): number {
    if (typeof value !== 'string' || value.length > 40) throw new Error(`Invalid ${label}`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const [year, month, day] = value.split('-').map(Number);
        const date = new Date(year, month - 1, day);
        if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day)
            throw new Error(`Invalid ${label}`);
        return new Date(year, month - 1, day + (endOfDay ? 1 : 0)).getTime();
    }
    const instant = parseIsoInstant(value);
    if (instant === null) throw new Error(`Invalid ${label}`);
    return instant;
}

const MAX_PERIOD_MS = 31 * 86_400_000;

export function periodRange(
    args: Record<string, unknown>,
    defaults: { from?: number; to?: number },
    maxMs = MAX_PERIOD_MS,
): ParsedPeriod {
    const rawFrom = optionalString(args, 'from');
    const rawTo = optionalString(args, 'to');
    let from: number | undefined;
    let to: number | undefined;
    if (rawFrom !== undefined) from = parseBound(rawFrom, 'from');
    if (rawTo !== undefined) to = parseBound(rawTo, 'to', true);
    if (from !== undefined && to === undefined) to = from + 86_400_000;
    if (from === undefined && to !== undefined) from = to - 86_400_000;
    const start = from ?? defaults.from ?? 0;
    const end = to ?? defaults.to ?? start + 86_400_000;
    if (end <= start || end - start > maxMs)
        throw new Error(`Use a period of at most ${Math.round(maxMs / 86_400_000)} days`);
    return {
        from: start,
        to: end,
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
    };
}
