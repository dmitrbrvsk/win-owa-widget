import { type alternatives } from './alternatives';
import { buildGrid, SLOT_MINUTES } from './availability';
import { type ConferenceCommand, type ConferenceView } from './conference';
import { emailKey } from './email';
import { DEFAULT_SMART_PREFERENCES, smartOptions } from './smartAvailability';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type CreateMeetingPrefill,
} from './types';
import { parseAvailabilityRequest } from './validate';

export interface WatchInput extends AvailabilityRequest {
    minutes: number;
    from: number;
    until: number;
    weekends: boolean;
    skipLunch: boolean;
    buffer: number;
}
export interface WatchRow extends WatchInput {
    id: number;
    found?: number;
    failed?: boolean;
}
export type WatchAction =
    | { kind: 'list' }
    | { kind: 'start'; input: WatchInput }
    | { kind: 'stop'; id: number }
    | { kind: 'draft' | 'skip'; id: number; offered: number | undefined };
export interface ScheduleApi {
    conference(action: ConferenceCommand, source?: string): Promise<ConferenceView | null>;
    alternativeTimes(id: string): Promise<Awaited<ReturnType<typeof alternatives>>>;
    watchSlots(action: WatchAction, source?: string): Promise<WatchRow[]>;
}
export const SCHEDULE_IPC = {
    conference: 'owa:conference',
    alternativeTimes: 'owa:alternativeTimes',
    watchSlots: 'owa:watchSlots',
} as const;

export function parseWatch(input: WatchInput, now = new Date()): WatchInput {
    const req = parseAvailabilityRequest(input, now);
    const { minutes, from, until, weekends, skipLunch, buffer } = input;
    if (
        !req.emails.length ||
        Date.parse(req.end) <= now.getTime() + minutes * 60_000 ||
        Date.parse(req.end) > now.getTime() + 31 * 86_400_000 ||
        ![minutes, from, until, buffer].every(Number.isInteger) ||
        minutes < 15 ||
        minutes > 240 ||
        from < 0 ||
        until > 24 ||
        (until - from) * 60 < minutes ||
        typeof weekends !== 'boolean' ||
        typeof skipLunch !== 'boolean' ||
        ![0, 5, 10, 15, 30].includes(buffer)
    )
        throw new Error('Проверьте время, участников и период поиска (до 31 дня) / Invalid watch');
    return { ...req, minutes, from, until, weekends, skipLunch, buffer };
}

/** Everyone on a watch must be explicitly free, including the combined owner calendar. */
export function confirmedSlots(input: WatchInput, result: AvailabilityResult, now: Date) {
    if (
        !result.self ||
        result.self.failed ||
        result.start !== input.start ||
        result.end !== input.end ||
        result.slotMinutes !== SLOT_MINUTES
    )
        return [];
    const me = emailKey(result.self.email);
    const others = input.emails
        .filter((email) => emailKey(email) !== me)
        .map((email) => result.people.find((p) => emailKey(p.email) === emailKey(email)));
    if (others.some((p) => !p || p.failed)) return [];
    const grid = buildGrid(
        Date.parse(input.start),
        Date.parse(input.end),
        [{ ...result.self, self: true }, ...others.filter((p) => p !== undefined)],
        {
            workdayStartHour: input.from,
            workdayEndHour: input.until,
            showWeekends: input.weekends,
        },
    );
    return smartOptions(
        grid,
        input.minutes,
        now,
        {
            allStarts: true,
            optionalEmails: [],
            ownEvents: [],
            preferences: {
                ...DEFAULT_SMART_PREFERENCES,
                bufferMinutes: input.buffer,
                avoidLunch: input.skipLunch,
                strictRequired: true,
            },
        },
        1000,
    )
        .filter((o) => !o.tentative.length)
        .map((o) => o.start)
        .toSorted((a, b) => a - b);
}

export interface WatchHost {
    valid: () => boolean;
    load: (request: AvailabilityRequest) => Promise<AvailabilityResult>;
    notify: (row: WatchRow) => void;
    draft: (prefill: CreateMeetingPrefill) => void;
}
interface Entry {
    scope: string;
    row: WatchRow;
    host: WatchHost;
    next: number;
    skip: Set<number>;
    checking?: boolean;
}
export class SlotWatches {
    private entries = new Map<number, Entry>();
    private sequence = 0;
    private active = false;

    clear() {
        this.entries.clear();
    }

    private current(entry: Entry) {
        if (this.entries.get(entry.row.id) !== entry) return false;
        if (!entry.host.valid() || Date.parse(entry.row.end) <= Date.now()) {
            this.entries.delete(entry.row.id);
            return false;
        }
        return true;
    }

    async run(scope: string, action: WatchAction, host: WatchHost) {
        if (!host.valid()) throw new Error('Недоступно / Unavailable');
        if (action.kind === 'start') {
            const input = parseWatch(action.input);
            if (this.entries.size >= 3) throw new Error('Максимум 3 поиска / Up to 3 watches');
            this.sequence += 1;
            const row = { ...input, id: this.sequence };
            this.entries.set(row.id, { scope, row, host, next: 0, skip: new Set() });
            await this.tick();
        } else if (action.kind !== 'list') {
            const entry = this.entries.get(action.id);
            if (entry?.scope !== scope || !this.current(entry))
                throw new Error('Поиск завершен / Expired');
            if (action.kind === 'stop') this.entries.delete(action.id);
            else if (!entry.row.found || action.offered !== entry.row.found || entry.checking)
                throw new Error('Проверьте актуальное окно / Review current slot');
            else if (action.kind === 'draft') await this.check(entry, true);
            else if (action.kind === 'skip') {
                entry.skip.add(entry.row.found);
                entry.row.found = undefined;
                entry.next = 0;
                await this.tick();
            }
        }
        if (!host.valid()) return [];
        return [...this.entries.values()]
            .filter((e) => this.current(e) && e.scope === scope)
            .map((e) => ({ ...e.row }));
    }

    async tick() {
        if (this.active) return;
        this.active = true;
        try {
            for (const e of this.entries.values()) {
                if (!this.current(e)) continue;
                if (e.row.found && e.row.found <= Date.now()) e.row.found = undefined;
                // eslint-disable-next-line no-await-in-loop -- The Exchange availability gate accepts one request at a time.
                if (!e.row.found && e.next <= Date.now()) await this.check(e, false);
            }
        } finally {
            this.active = false;
        }
    }

    private async check(e: Entry, open: boolean) {
        if (e.checking) return;
        e.checking = true;
        const { row, host } = e;
        const { start, end, emails, found, minutes } = row;
        try {
            const result = await host.load({ start, end, emails });
            if (!this.current(e)) return;
            const times = confirmedSlots(row, result, new Date()).filter((t) => !e.skip.has(t));
            row.failed = false;
            if (open && found && times.includes(found)) {
                host.draft({
                    attendees: emails,
                    start: new Date(found).toISOString(),
                    end: new Date(found + minutes * 60_000).toISOString(),
                });
                this.entries.delete(row.id);
                return;
            }
            [row.found] = times;
            if (row.found) host.notify({ ...row });
            if (open) throw new Error('Окно уже занято / Slot no longer available');
        } catch (error) {
            if (!this.current(e)) return;
            if (!open || row.found === found) row.failed = true;
            if (open) throw error;
        } finally {
            e.next = Date.now() + 300_000;
            e.checking = false;
        }
    }
}
