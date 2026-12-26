import { type AgendaNode } from './agenda';
import { type AttendeeKind } from './calendar-types';
import { type MeetingOptions } from './meeting-options';

export interface ParticipantGroup {
    id: string;
    name: string;
    emails: string[];
}

export interface ParticipantGroupInput {
    id?: string;
    name: string;
    emails: string[];
}

export interface ParticipantGroupState {
    account: string;
    groups: ParticipantGroup[];
}

/** A person from the server directory or from the meetings already loaded, offered while typing recipients. */
export interface PersonSuggestion {
    name: string;
    email: string;
}

/** What the "Create meeting" window sends. The main process validates it again and asks the person before anything leaves the machine. */
/** How a meeting repeats. "weekdays" is Monday to Friday; "biweekly" is every second week. */
export type RecurrenceKind = 'none' | 'daily' | 'weekdays' | 'weekly' | 'biweekly';

/** When a repeating meeting stops. There is no "never": a series without an end is a series nobody counted. */
export type RecurrenceEnd = { kind: 'count'; count: number } | { kind: 'until'; date: string };

export interface Recurrence {
    kind: RecurrenceKind;
    /** Absent only for `kind: 'none'`. */
    end?: RecurrenceEnd;
}

export interface CreateMeetingInput extends MeetingOptions {
    title: string;
    /** ISO 8601 instants (UTC). */
    start: string;
    end: string;
    requiredAttendees: string[];
    optionalAttendees: string[];
    location: string;
    /** Plain text. */
    body: string;
    agenda?: AgendaNode[];
    recurrence: Recurrence;
}

/** A change to a meeting the person organizes. The id is the meeting's; everything else is the new state. */
export interface EditMeetingInput extends CreateMeetingInput {
    id: string;
}

/** What the main process found the meeting to be before the change: the diff is computed there, not in the window. */
export interface MeetingBefore extends MeetingOptions {
    occurrence?: boolean;
    id: string;
    changeKey?: string;
    title: string;
    start: string;
    end: string;
    location: string;
    body: string;
    /** The formatted version of `body`, when the description has one. */
    agenda?: AgendaNode[];
    requiredAttendees: string[];
    optionalAttendees: string[];
    /** Lists holding people Exchange gave no e-mail for: resending such a list would uninvite them. */
    withoutEmail?: AttendeeKind[];
}

/** What another window may ask the "Create meeting" form to start with. Everything is optional. */
export interface CreateMeetingPrefill extends MeetingOptions {
    repeat?: 'weekdays';
    /** ISO 8601 instants. */
    start?: string;
    end?: string;
    /** E-mail addresses (required attendees). */
    attendees?: string[];
    optional?: string[];
    title?: string;
    location?: string;
    body?: string;
    /** Set only by the main process when a meeting is opened for editing. */
    agenda?: AgendaNode[];
    bodyTruncated?: boolean;
    /** Set when the form is editing a meeting that already exists; the window then saves instead of creating. */
    editId?: string;
    /** Whether that meeting is part of a series, so the form can explain that only this occurrence changes. */
    editRecurring?: boolean;
    /** Version verified by the main process when it opened an occurrence for editing. */
    editChangeKey?: string;
}
