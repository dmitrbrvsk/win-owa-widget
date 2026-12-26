import { weekStart } from './availability';
import { addDays, isEffectivelyCancelled, startOfDay } from './events';
import { freeWindows, type Span } from './free-time';
import { type ConfirmLang, formatWhen } from './meeting-confirm';
import { type MeetingExtras } from './meeting-extras';
import { canSuggestFocus, dateIsLoaded } from './productivity';
import { type Workday } from './timeline';
import { type CalendarEvent, type Snapshot } from './types';

export interface PreparationData {
    note: string;
    extras: MeetingExtras;
    previous?: { start: string; note: string; tasks: MeetingExtras['tasks'] };
}
export interface FocusPlanInput {
    slots: Array<{ start: string; end: string }>;
}
export interface FocusPlanResult {
    status: 'created' | 'partial' | 'cancelled';
    created: number;
    attempted: number;
    total: number;
    uncertain?: boolean;
}
export interface RescheduleInput {
    id: string;
    start: string;
    end: string;
    expectedChangeKey: string;
}
export const MAX_FOCUS_BLOCKS = 5;

/** Use the server's series identity and account, never a similar title. */
export function previousOccurrence(
    event: CalendarEvent,
    events: CalendarEvent[],
): CalendarEvent | undefined {
    if (!event.seriesId || !event.isRecurring) return undefined;
    return events
        .filter(
            (other) =>
                other.id !== event.id &&
                other.seriesId === event.seriesId &&
                other.accountId === event.accountId &&
                other.isRecurring &&
                !isEffectivelyCancelled(other) &&
                other.responseType !== 'declined' &&
                Date.parse(other.start) < Date.parse(event.start),
        )
        .toSorted((a, b) => Date.parse(b.start) - Date.parse(a.start))[0];
}

/** Spread across workdays first; extra blocks in a day keep a 15-minute break. */
export function weeklyFocusSlots(
    snap: Snapshot,
    day: Date,
    now: Date,
    minutes: number,
    count: number,
): Span[] {
    if (
        ![30, 60, 90, 120].includes(minutes) ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > MAX_FOCUS_BLOCKS
    )
        return [];
    const work: Workday = {
        startHour: snap.settings.workdayStartHour,
        endHour: snap.settings.workdayEndHour,
    };
    const choices: Span[][] = [];
    for (let i = 0; i < 5; i++) {
        const date = addDays(weekStart(day), i);
        const states = snap.accounts?.length
            ? snap.accounts.map((account) => ({
                  phase: account.phase,
                  lastSuccess: account.lastSuccess,
              }))
            : [snap.sync];
        if (
            date < startOfDay(now) ||
            states.some(
                (sync) =>
                    !dateIsLoaded(date, sync, snap.demo) ||
                    !canSuggestFocus(date, now, sync, snap.demo, snap.settings.syncIntervalMinutes),
            )
        )
            continue;
        const occupiedAllDay = snap.events.some(
            (event) =>
                event.isAllDay &&
                event.showAs !== 'free' &&
                !isEffectivelyCancelled(event) &&
                event.responseType !== 'declined' &&
                Date.parse(event.start) < addDays(date, 1).getTime() &&
                Date.parse(event.end) > date.getTime(),
        );
        if (occupiedAllDay) continue;
        const candidates: Span[] = [];
        for (const gap of freeWindows(
            snap.events,
            date,
            work,
            new Date(now.getTime() + 60_000),
            minutes,
        )) {
            for (
                let { start } = gap;
                start + minutes * 60_000 <= gap.end && candidates.length < count;
                start += (minutes + 15) * 60_000
            )
                candidates.push({ start, end: start + minutes * 60_000 });
        }
        choices.push(candidates);
    }
    const out: Span[] = [];
    for (let round = 0; round < count; round++)
        for (const options of choices) {
            if (options[round] && out.length < count) out.push(options[round]);
        }
    return out.toSorted((a, b) => a.start - b.start);
}

export function editableTime(event: CalendarEvent): boolean {
    return (
        event.isOrganizer && !!event.changeKey && !event.isAllDay && !isEffectivelyCancelled(event)
    );
}

/** Drag positions are local clock minutes, snapped to 15 minutes. Refuse DST gaps. */
export function droppedTime(event: CalendarEvent, day: Date, minute: number): Span | undefined {
    if (!editableTime(event) || !Number.isFinite(minute)) return undefined;
    const rounded = Math.round(minute / 15) * 15;
    if (rounded < 0 || rounded >= 1440) return undefined;
    const date = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, rounded);
    if (date.getHours() * 60 + date.getMinutes() !== rounded) return undefined;
    const duration = Date.parse(event.end) - Date.parse(event.start);
    if (!(duration > 0) || duration >= 86_400_000) return undefined;
    return { start: date.getTime(), end: date.getTime() + duration };
}

export interface CalendarPlanningApi {
    reserveFocusPlan(input: FocusPlanInput, source?: string): Promise<FocusPlanResult>;
    rescheduleMeeting(input: RescheduleInput): Promise<CreateMeetingResult>;
    getPreparation(account: string, eventId: string): Promise<PreparationData>;
    openPreparationLink(account: string, eventId: string, url: string): Promise<void>;
}

export type CreateMeetingResult =
    | { status: 'focusPlan'; invited: 0; result: FocusPlanResult }
    /** `invited` is how many people got an invitation (0: the meeting was only saved to the calendar). */
    | { status: 'created'; invited: number }
    /** The meeting was changed; `invited` is how many people were told. */
    | { status: 'updated'; invited: number }
    /** The meeting was called off; `invited` is how many people were told. */
    | { status: 'cancelledMeeting'; invited: number }
    /** The organizer was sent the person's answer with a comment (and, maybe, another time). */
    | { status: 'replied'; invited: number }
    /** The person pressed "Cancel" in the native confirmation: nothing was sent. */
    | { status: 'cancelled' };

export function focusPlanMessage(
    result: FocusPlanResult,
    chosen: readonly Span[],
    lang: ConfirmLang,
): string {
    const ru = lang === 'ru';
    const created = `${ru ? 'Создано' : 'Created'}: ${result.created}/${result.total}.`;
    if (result.status !== 'partial') return created;
    const attempts = `${ru ? 'Попыток отправки' : 'Attempts'}: ${result.attempted}.`;
    const lines = [created, attempts];
    if (result.uncertain) {
        const last = chosen[result.attempted - 1];
        const when = formatWhen(
            new Date(last.start).toISOString(),
            new Date(last.end).toISOString(),
            lang,
        );
        lines.push(
            ru
                ? `Проверьте в Exchange, создан ли блок ${when}. Автоматического повтора не будет.`
                : `Check Exchange for the block on ${when}. It will not be sent again automatically.`,
        );
    }
    lines.push(
        ru
            ? 'Создание остановлено. Обновите календарь перед новым планом.'
            : 'Creation stopped. Refresh your calendar before planning again.',
    );
    return lines.join(' ');
}
