import { addDays, isEffectivelyCancelled, organizedByMe, startOfDay } from './events';
import { allDayLength, allDayRange } from './meeting-options';
import { focusSlot } from './productivity';
import { clean } from './text';
import { type Workday } from './timeline';
import { type CalendarEvent, type EventDetails } from './types';

export interface VacationReply {
    first: string;
    last: string;
    message: string;
}

export function vacationRange(first: string, last: string, now: Date) {
    if (typeof first !== 'string' || typeof last !== 'string') return;
    const period = allDayRange(first, last);
    if (!period || period.start < startOfDay(now) || allDayLength(+period.start, +period.end) > 366)
        return;
    return period;
}

export function validateReply(input: VacationReply, now: Date) {
    const range = input && vacationRange(input.first, input.last, now);
    if (
        !range ||
        typeof input.message !== 'string' ||
        !input.message.trim() ||
        input.message.length > 1000 ||
        clean(input.message, 1000) !== input.message ||
        /[<>]/.test(input.message)
    )
        throw new Error('Проверьте даты и текст автоответа / Invalid dates or reply');
    return {
        start: range.start.toISOString(),
        end: range.end.toISOString(),
        message: input.message.trim(),
    };
}

export function vacationMeetings(events: CalendarEvent[], start: Date, end: Date) {
    return events
        .filter(
            (e) =>
                !isEffectivelyCancelled(e) &&
                e.responseType !== 'declined' &&
                Date.parse(e.start) < +end &&
                Date.parse(e.end) > +start,
        )
        .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
export function myRole(detail: EventDetails) {
    const email = detail.self?.toLowerCase();
    return email ? detail.attendees.find((a) => a.email?.toLowerCase() === email)?.kind : undefined;
}

export function returnSlot(
    events: CalendarEvent[],
    end: Date,
    work: Workday,
    loaded: (date: Date) => boolean,
) {
    let day = end;
    while (day.getDay() === 0 || day.getDay() === 6) day = addDays(day, 1);
    if (!loaded(day)) return;
    const gap = focusSlot(events, day, work, day, 60);
    if (gap)
        return {
            start: new Date(gap.start).toISOString(),
            end: new Date(gap.end).toISOString(),
        };
}

export async function declineSelected(
    meetings: CalendarEvent[],
    selected: Set<string>,
    comment: string,
    {
        send,
        active,
        done,
    }: {
        send: (id: string, comment: string, expectedChangeKey: string) => Promise<boolean>;
        active: () => boolean;
        done: (id: string) => void;
    },
) {
    for (const event of meetings) {
        if (!active()) return;
        if (!selected.has(event.id) || organizedByMe(event) || !event.changeKey) continue;
        // eslint-disable-next-line no-await-in-loop -- cancelling one system dialog stops subsequent invitations
        if (!(await send(event.id, comment, event.changeKey))) return;
        done(event.id);
    }
}
