// What changed in the calendar between two syncs, and how to say it in a notification.
// Pure functions: the main process shows the result with a Windows notification.
import { displayTitle, isEffectivelyCancelled, organizedByMe } from './events';
import { oneLine } from './text';
import { type CalendarEvent } from './types';

export type ChangeKind = 'moved' | 'cancelled' | 'invited' | 'venue';

function changedVenue(was: CalendarEvent, event: CalendarEvent) {
    if (organizedByMe(event) || event.responseType === 'declined' || isEffectivelyCancelled(was))
        return;
    const link = (was.joinUrl ?? '') !== (event.joinUrl ?? '');
    const room = (e: CalendarEvent) => (e.location ?? '').replace(e.joinUrl || '', '').trim();
    if (room(was) !== room(event)) return link ? 'both' : 'room';
    return link ? 'link' : undefined;
}

export interface EventChange {
    kind: ChangeKind;
    venue?: 'link' | 'room' | 'both';
    event: CalendarEvent;
    /** The meeting as it was, for "moved" and "cancelled". */
    was?: CalendarEvent;
}

/**
 * Compares the meetings the widget showed with the ones the server just returned. A meeting that is
 * over is not worth a notification, and neither is anything when there was nothing to compare with
 * (the first sync of an account).
 *
 * The loaded period moves forward every day. `loadedUntil` is where it ended last time: a meeting past
 * it was simply not loaded before, so an old unanswered invitation there is not a new one.
 */
export function diffEvents(
    before: CalendarEvent[],
    after: CalendarEvent[],
    now: Date,
    loadedUntil?: Date,
    hasBaseline = before.length > 0,
): EventChange[] {
    if (!hasBaseline) return [];
    const known = loadedUntil?.getTime() ?? Infinity;
    const old = new Map(before.map((e) => [e.id, e]));
    const changes: EventChange[] = [];
    for (const e of after) {
        if (new Date(e.end) <= now) continue;
        const was = old.get(e.id);
        if (!was) {
            // Something new that is waiting for an answer: an invitation from someone else.
            if (
                e.responseType === 'notResponded' &&
                !organizedByMe(e) &&
                !isEffectivelyCancelled(e) &&
                Date.parse(e.start) < known
            )
                changes.push({ kind: 'invited', event: e });
            continue;
        }
        if (!isEffectivelyCancelled(was) && isEffectivelyCancelled(e)) {
            changes.push({ kind: 'cancelled', event: e, was });
        } else if (!isEffectivelyCancelled(e)) {
            const venue = changedVenue(was, e);
            if (was.start !== e.start || was.end !== e.end)
                changes.push({ kind: 'moved', event: e, was, ...(venue && { venue }) });
            else if (venue) changes.push({ kind: 'venue', event: e, was, venue });
        }
    }
    return changes;
}

export interface Note {
    title: string;
    body: string;
    /** The meeting a click opens; none for a summary. */
    eventId?: string;
    /** A new invitation: the notification offers an Accept button. */
    accept?: boolean;
}

type Lang = 'ru' | 'en';

const LOCALE: Record<Lang, string> = { ru: 'ru-RU', en: 'en-GB' };

const WORDS = {
    ru: {
        moved: 'Встречу перенесли',
        link: 'Ссылка на звонок изменилась',
        room: 'Место встречи изменилось',
        both: 'Место и ссылка изменились',
        cancelled: 'Встречу отменили',
        invited: 'Новое приглашение',
        summary: 'Изменения в календаре',
        today: 'сегодня',
        tomorrow: 'завтра',
        now: 'Теперь',
        was: 'было',
        invites: (who: string | undefined, title: string) =>
            who ? `${who} приглашает на «${title}»` : `Приглашают на «${title}»`,
        counts: (m: number, c: number, i: number) =>
            [m && `перенесено: ${m}`, c && `отменено: ${c}`, i && `новых приглашений: ${i}`]
                .filter(Boolean)
                .join(' · '),
    },
    en: {
        moved: 'Meeting rescheduled',
        link: 'Call link changed',
        room: 'Meeting location changed',
        both: 'Location and call link changed',
        cancelled: 'Meeting cancelled',
        invited: 'New invitation',
        summary: 'Calendar changes',
        today: 'today',
        tomorrow: 'tomorrow',
        now: 'Now',
        was: 'was',
        invites: (who: string | undefined, title: string) =>
            who ? `${who} invites you to “${title}”` : `You are invited to “${title}”`,
        counts: (m: number, c: number, i: number) =>
            [m && `rescheduled: ${m}`, c && `cancelled: ${c}`, i && `new invitations: ${i}`]
                .filter(Boolean)
                .join(' · '),
    },
} as const;

const clock = (d: Date, lang: Lang) =>
    new Intl.DateTimeFormat(LOCALE[lang], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(d);
const dayLabel = (d: Date, lang: Lang) =>
    new Intl.DateTimeFormat(LOCALE[lang], {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
    }).format(d);

function sameDay(a: Date, b: Date) {
    return (
        a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate()
    );
}

function relativeDay(date: Date, now: Date, lang: Lang): string {
    if (sameDay(date, now)) return WORDS[lang].today;
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return sameDay(date, tomorrow) ? WORDS[lang].tomorrow : dayLabel(date, lang);
}

/** Show both local days across midnight. An all-day event ends at the next day's boundary. */
export function whenText(
    e: Pick<CalendarEvent, 'start' | 'end' | 'isAllDay'>,
    now: Date,
    lang: Lang,
    omitRepeatedDay = false,
): string {
    const start = new Date(e.start);
    const end = new Date(e.end);
    const day = relativeDay(start, now, lang);
    if (e.isAllDay) {
        if (end > start) end.setTime(end.getTime() - 1);
        return sameDay(start, end) ? day : `${day} – ${relativeDay(end, now, lang)}`;
    }
    const from = clock(start, lang);
    const to = clock(end, lang);
    if (!sameDay(start, end)) {
        return `${day} ${from} – ${relativeDay(end, now, lang)} ${to}`;
    }
    const time = `${from}–${to}`;
    return omitRepeatedDay ? time : `${day} ${time}`;
}

/** Foreign text (a stranger's subject line) goes into a notification as one short clean line. */
const title = (e: CalendarEvent) => oneLine(displayTitle(e), 100);

export function describeChange(c: EventChange, now: Date, lang: Lang): Note {
    const w = WORDS[lang];
    const name = title(c.event);
    switch (c.kind) {
        case 'venue':
            return {
                title: w[c.venue ?? 'both'],
                body: `${name}\n${whenText(c.event, now, lang)}`,
                eventId: c.event.id,
            };
        case 'moved': {
            const was = c.was!;
            const before = whenText(
                was,
                now,
                lang,
                sameDay(new Date(was.start), new Date(c.event.start)),
            );
            return {
                title: c.venue ? `${w.moved} · ${w[c.venue]}` : w.moved,
                body: `${name}\n${w.now} ${whenText(c.event, now, lang)} (${w.was} ${before})`,
                eventId: c.event.id,
            };
        }
        case 'cancelled':
            return {
                title: w.cancelled,
                body: `${name}\n${whenText(c.was ?? c.event, now, lang)}`,
                eventId: c.event.id,
            };
        case 'invited':
            return {
                title: w.invited,
                body: `${w.invites(c.event.organizer ? oneLine(c.event.organizer, 60) : undefined, name)}\n${whenText(c.event, now, lang)}`,
                eventId: c.event.id,
                accept: true,
            };
    }
}

/** Individual notifications up to this many per sync; more than that becomes one summary (a series edited at once changes dozens of meetings). */
export const MAX_INDIVIDUAL = 3;

export function describeChanges(changes: EventChange[], now: Date, lang: Lang): Note[] {
    if (changes.length === 0) return [];
    if (changes.length <= MAX_INDIVIDUAL) return changes.map((c) => describeChange(c, now, lang));
    const venues = changes.filter((c) => c.kind === 'venue' || c.venue).length;
    const count = (k: ChangeKind) => changes.filter((c) => c.kind === k).length;
    return [
        {
            title: WORDS[lang].summary,
            body: [
                WORDS[lang].counts(count('moved'), count('cancelled'), count('invited')),
                venues && (lang === 'ru' ? 'место или ссылка: ' : 'location or link: ') + venues,
            ]
                .filter(Boolean)
                .join(' · '),
        },
    ];
}
