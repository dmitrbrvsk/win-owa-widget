import {
    type AvailabilityGrid,
    LUNCH,
    selectTimeOptions,
    slotCount,
    type TimeOption,
} from './availability';
import { dedupeEmails, emailKey } from './email';
import { isEffectivelyCancelled } from './events';
import { classify, indexPerson, rankScore } from './smart-availability-scoring';
import { type CalendarEvent, type CreateMeetingPrefill } from './types';

const MINUTE = 60_000;
export const BUFFER_MINUTES: readonly number[] = [0, 5, 10, 15, 30];
export type PreferredTime = 'any' | 'morning' | 'afternoon' | 'custom';
export interface SmartPreferences {
    bufferMinutes: number;
    preferredTime: PreferredTime;
    preferredStart: number;
    preferredEnd: number;
    avoidLunch: boolean;
    protectFocus: boolean;
    strictRequired: boolean;
}

export const DEFAULT_SMART_PREFERENCES: SmartPreferences = {
    bufferMinutes: 0,
    preferredTime: 'any',
    preferredStart: 9 * 60,
    preferredEnd: 12 * 60,
    avoidLunch: true,
    protectFocus: true,
    strictRequired: false,
};

export interface SmartSearch {
    allStarts?: boolean;
    preferences: SmartPreferences;
    optionalEmails: readonly string[];
    /** Only the signed-in user's cache; other calendars are never queried for extra details. */
    ownEvents: readonly CalendarEvent[];
}

export interface SmartTimeOption extends TimeOption {
    optionalBusy: string[];
    optionalTentative: string[];
    optionalUnknown: string[];
    optionalCount: number;
    optionalFree: number;
    preferred: boolean;
    overLunch: boolean;
}

type Range = { start: number; end: number };
function preferredRange(p: SmartPreferences): Range | undefined {
    if (p.preferredTime === 'morning') return { start: 0, end: 12 * 60 };
    if (p.preferredTime === 'afternoon') return { start: 13 * 60, end: 24 * 60 };
    if (p.preferredTime === 'custom') return { start: p.preferredStart, end: p.preferredEnd };
    return undefined;
}

function wallTime(day: number, minute: number): number {
    const d = new Date(day);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minute).getTime();
}

function overlap(a: Range, b: Range): number {
    return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
}

function focusRanges(events: readonly CalendarEvent[], prefs: SmartPreferences): Range[] {
    if (!prefs.protectFocus) return [];
    return events
        .filter(
            (e) =>
                !e.isAllDay &&
                !isEffectivelyCancelled(e) &&
                e.responseType !== 'declined' &&
                e.title.trim().toLowerCase() === 'focus time',
        )
        .map((e) => ({ start: Date.parse(e.start), end: Date.parse(e.end) }))
        .filter((s) => s.end > s.start);
}

function validSearch(
    grid: AvailabilityGrid,
    duration: number,
    limit: number,
    preference: Range | undefined,
    buffer: number,
): boolean {
    if (
        !Number.isInteger(duration) ||
        duration < 15 ||
        duration > 240 ||
        limit <= 0 ||
        !grid.people.length
    )
        return false;
    if (!BUFFER_MINUTES.includes(buffer)) return false;
    return (
        !preference ||
        (Number.isInteger(preference.start) &&
            Number.isInteger(preference.end) &&
            preference.start >= 0 &&
            preference.end <= 1440 &&
            preference.end > preference.start)
    );
}

/** Smart recommendations only use already loaded free/busy and own Focus Time.
 * Required attendees and the organizer block confirmed busy/OoF slots; optional attendance
 * only affects ranking. All chosen times are real starts within a single working day. */
export function smartOptions(
    grid: AvailabilityGrid,
    durationMinutes: number,
    now: Date,
    search: SmartSearch,
    limit = 5,
): SmartTimeOption[] {
    const { preferences: prefs } = search;
    const preference = preferredRange(prefs);
    if (!validSearch(grid, durationMinutes, limit, preference, prefs.bufferMinutes)) return [];
    const step = grid.slotMinutes * MINUTE;
    const length = durationMinutes * MINUTE;
    if (!(step > 0)) return [];
    const count = slotCount(grid.windowStart, grid.windowEnd, grid.slotMinutes);
    const optional = new Set(search.optionalEmails.map(emailKey));
    const indexes = grid.people.map((p) =>
        indexPerson(p, count, !p.self && optional.has(emailKey(p.email))),
    );
    const focus = focusRanges(search.ownEvents, prefs);
    const buffer = prefs.bufferMinutes * MINUTE;
    const candidates: SmartTimeOption[] = [];
    const days: number[] = [];
    const nowMs = now.getTime();
    for (const slot of grid.slots) {
        const day = grid.days[slot.day];
        const last = grid.slots[day.first + day.count - 1];
        const { start } = slot;
        const end = start + length;
        if (start < nowMs || end > last.end || end > grid.windowEnd) continue;
        const span = { start, end };
        const padded = { start: start - buffer, end: end + buffer };
        if (focus.some((f) => overlap(f, padded) > 0)) continue;
        const lunch = overlap(span, {
            start: wallTime(day.date, LUNCH.startMin),
            end: wallTime(day.date, LUNCH.endMin),
        });
        if (prefs.avoidLunch && lunch > 0) continue;
        const from = Math.floor((padded.start - grid.windowStart) / step);
        const to = Math.ceil((padded.end - grid.windowStart) / step);
        const conflicts = classify(indexes, from, to, count, prefs.strictRequired);
        if (!conflicts) continue;
        const preferred = preference
            ? overlap(span, {
                  start: wallTime(day.date, preference.start),
                  end: wallTime(day.date, preference.end),
              })
            : length;
        const {
            optionalCount,
            optionalBusy,
            optionalTentative,
            optionalUnknown,
            tentative,
            unknown,
        } = conflicts;
        candidates.push({
            start,
            end,
            kind: tentative.length ? 'tentative' : 'free',
            tentative,
            unknown,
            optionalBusy,
            optionalTentative,
            optionalUnknown,
            optionalCount,
            optionalFree:
                optionalCount -
                optionalBusy.length -
                optionalTentative.length -
                optionalUnknown.length,
            preferred: preferred === length,
            overLunch: lunch > 0,
            score: rankScore(conflicts, {
                preferenceOverlap: preferred,
                length,
                start,
                now: nowMs,
                weekend: day.weekend,
            }),
        });
        days.push(slot.day);
    }
    if (search.allStarts) return candidates;
    return selectTimeOptions(candidates, days, limit).toSorted(
        (a, b) => b.score - a.score || a.start - b.start,
    );
}

/** Roles remain distinct when opening the editable meeting draft; no invitation is sent here. */
export function smartMeetingPrefill(
    option: SmartTimeOption,
    required: readonly string[],
    optional: readonly string[],
    title?: string,
): CreateMeetingPrefill {
    const attendees = dedupeEmails(required);
    const requiredKeys = new Set(attendees.map(emailKey));
    return {
        start: new Date(option.start).toISOString(),
        end: new Date(option.end).toISOString(),
        attendees,
        optional: dedupeEmails(optional).filter((email) => !requiredKeys.has(emailKey(email))),
        ...(title && { title }),
    };
}

export function fullyAvailable(option: SmartTimeOption): boolean {
    return (
        option.kind === 'free' &&
        !option.unknown.length &&
        option.optionalCount === option.optionalFree
    );
}
