import { type InsightDay } from './meeting-insights';
import { MAX_STATS_DAYS } from './stats';

const FIELDS = [
    'meetings',
    'scheduledMinutes',
    'busyMinutes',
    'workMinutes',
    'busyWorkMinutes',
    'outsideWorkMinutes',
    'focusMinutes',
    'longestFocusMinutes',
    'recurringMeetings',
    'recurringMinutes',
    'allDay',
] as const;
const HEADER = ['date', ...FIELDS];

export interface StatsExportApi {
    exportMeetingStats(days: InsightDay[]): Promise<boolean>;
}

export function statsCsv(raw: unknown): string {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_STATS_DAYS)
        throw new Error('Invalid statistics export');
    const lines = [HEADER.join(',')];
    const seen = new Set<string>();
    for (const entry of raw) {
        if (!entry || typeof entry !== 'object') throw new Error('Invalid statistics row');
        const row = entry as Record<string, unknown>;
        const { date } = row;
        if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || seen.has(date))
            throw new Error('Invalid statistics date');
        const at = new Date(date);
        if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== date)
            throw new Error('Invalid statistics date');
        seen.add(date);
        const numbers = FIELDS.map((key) => {
            const value = row[key];
            if (
                typeof value !== 'number' ||
                !Number.isSafeInteger(value) ||
                value < 0 ||
                value > 10_000_000
            )
                throw new Error('Invalid statistics number');
            return value.toString();
        });
        lines.push([date, ...numbers].join(','));
    }
    return `\uFEFF${lines.join('\r\n')}\r\n`;
}
