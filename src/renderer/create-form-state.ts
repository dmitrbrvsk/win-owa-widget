import { type AgendaNode } from '../shared/agenda';
import { dedupeEmails } from '../shared/email';
import {
    dateText,
    defaultSlot,
    type Slot,
    slotFromPrefill,
    type WorkHours,
} from '../shared/meeting-form';
import { type ShowAs } from '../shared/meeting-options';
import {
    type CalendarEvent,
    type CreateMeetingPrefill,
    type Recurrence,
    type RecurrenceKind,
} from '../shared/types';

export interface Form {
    isAllDay: boolean;
    lastDate: string;
    showAs: ShowAs;
    isPrivate: boolean;
    title: string;
    slot: Slot;
    required: string[];
    optional: string[];
    draftRequired: string;
    draftOptional: string;
    location: string;
    body: string;
    agenda?: AgendaNode[];
    /** The meeting had a formatted description when the editor opened. */
    formatted?: boolean;
    bodyTruncated?: boolean;
    repeat: RecurrenceKind;
    /** How the series ends; only read when `repeat` is not "none". */
    endKind: 'count' | 'until';
    count: number;
    until: string;
    /** Set when the form is changing a meeting that exists, instead of creating one. */
    editId?: string;
    editRecurring?: boolean;
    editChangeKey?: string;
    /** Who was invited when the editor opened. */
    editGuests?: string[];
}

export function emptyForm(now = new Date(), hours?: WorkHours): Form {
    const slot = defaultSlot(now, hours);
    return {
        title: '',
        isAllDay: false,
        lastDate: slot.date,
        showAs: 'busy',
        isPrivate: false,
        slot,
        required: [],
        optional: [],
        draftRequired: '',
        draftOptional: '',
        location: '',
        body: '',
        repeat: 'none',
        endKind: 'count',
        count: 10,
        until: dateText(new Date(now.getFullYear(), now.getMonth() + 1, now.getDate())),
    };
}

export function formFromPrefill(
    p: CreateMeetingPrefill,
    now = new Date(),
    hours?: WorkHours,
): Form {
    const slot = slotFromPrefill(p, now, hours);
    return {
        ...emptyForm(now, hours),
        repeat: p.repeat ?? 'none',
        isAllDay: p.isAllDay === true,
        showAs: p.showAs ?? 'busy',
        isPrivate: p.isPrivate === true,
        lastDate: p.isAllDay && p.end ? dateText(new Date(Date.parse(p.end) - 1)) : slot.date,
        title: p.title ?? '',
        slot,
        required: dedupeEmails(p.attendees ?? []),
        optional: dedupeEmails(p.optional ?? []),
        location: p.location ?? '',
        body: p.body ?? '',
        agenda: p.agenda,
        formatted: !!p.agenda,
        bodyTruncated: p.bodyTruncated,
        editId: p.editId,
        editRecurring: p.editRecurring,
        editChangeKey: p.editChangeKey,
        ...(p.editId ? { editGuests: [...(p.attendees ?? []), ...(p.optional ?? [])] } : {}),
    };
}

/** The meeting being edited as the calendar shows it now, whatever the form says. */
export function originalMeeting(f: Form, events: readonly CalendarEvent[]) {
    const event = f.editId ? events.find((e) => e.id === f.editId) : undefined;
    return event && { start: event.start, end: event.end, emails: f.editGuests ?? [] };
}

export const REPEATS: readonly RecurrenceKind[] = [
    'none',
    'daily',
    'weekdays',
    'weekly',
    'biweekly',
];

/** What the form sends as the recurrence; an existing meeting is never turned into a series here. */
export function recurrenceOf(f: Form): Recurrence {
    if (f.editId || f.repeat === 'none') return { kind: 'none' };
    return {
        kind: f.repeat,
        end:
            f.endKind === 'count'
                ? { kind: 'count', count: f.count }
                : { kind: 'until', date: f.until },
    };
}
