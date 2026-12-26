import { type AgendaNode } from './agenda';
import { type COLORS } from './meeting-extras';
import { type MeetingOptions } from './meeting-options';

export type MeetingPlatform = 'teams' | 'zoom' | 'webex' | 'googleMeet' | 'ktalk' | 'generic';

export type ResponseType = 'accepted' | 'tentative' | 'declined' | 'organizer' | 'notResponded';

export type RsvpAction = 'accept' | 'tentative' | 'decline';

export interface CalendarEvent extends MeetingOptions {
    /** Exchange ItemId (stable per occurrence). */
    id: string;
    accountId?: string;
    accountColor?: string;
    accountLabel?: string;
    changeKey?: string;
    title: string;
    /** ISO 8601 instants. Dates travel as strings across IPC. */
    start: string;
    end: string;
    isAllDay: boolean;
    /** Stable server identity shared by occurrences, never inferred from the subject. */
    seriesId?: string;
    location?: string;
    organizer?: string;
    /** The organizer's SMTP address when the server gave one: it feeds the suggestions of the "Create meeting" form. */
    organizerEmail?: string;
    bodyPreview?: string;
    joinUrl?: string;
    platform: MeetingPlatform;
    isCancelled: boolean;
    isOrganizer: boolean;
    responseType: ResponseType;
    categories: string[];
    /** Parallel to categories. -1 denotes an uncolored or unknown category. */
    categoryPresets?: number[];
    isRecurring: boolean;
    hasAttachments?: boolean;
    favorite?: boolean;
    important?: boolean;
    localCategory?: string;
    localColor?: keyof typeof COLORS;
}

/** Another time for a meeting, as the person would like it: two instants with a zone. */
export interface ReplyProposal {
    start: string;
    end: string;
}

/** An answer to an invitation that carries words: a comment, another time, or both. */
export interface MeetingReplyInput {
    /** The invitation version selected before starting a batch of replies. */
    expectedChangeKey?: string;
    series?: boolean;
    eventId: string;
    action: RsvpAction;
    /** Plain text, at most `MAX_REPLY_COMMENT` characters; may be empty when a time is proposed. */
    comment: string;
    proposal?: ReplyProposal;
}

export interface ReplyOptions {
    series: boolean;
    notify: boolean;
}

export type AttendeeKind = 'required' | 'optional';

export interface EventAttendee {
    name: string;
    email?: string;
    kind: AttendeeKind;
    response: ResponseType;
}

export interface MeetingFile {
    id: string;
    name: string;
    size: number;
    contentType: string;
}

export type FileAction = 'preview' | 'save' | 'all';
export interface FileResult {
    text?: string;
    image?: string;
    saved?: number;
    failed?: number;
}

export interface EventDetails {
    attachments?: MeetingFile[];
    agenda?: AgendaNode[];
    attendees: EventAttendee[];
    /** Plain text only: markup from an invitation never reaches the window. */
    bodyText?: string;
    /** The signed-in person's own address, when Exchange tells it: a copy must not invite them. */
    self?: string;
}

export interface ReminderPayload {
    /** Regular reminders in a batch that also contains call warnings. */
    regularIds?: string[];
    callAlerts?: Array<{ id: string; kind: 'switch' | 'missing' }>;
    events: CalendarEvent[];
}

// ---------- Meeting statistics ----------

/**
 * The period the statistics window asks the server for. The widget keeps only a short range in
 * memory, so the window asks for the whole period at once; the main process validates it (at most
 * 60 days, near today) and answers with the same `CalendarEvent[]` the rest of the app uses.
 */
export interface StatsRequest {
    /** ISO 8601 instants; the period is at most 60 days. */
    start: string;
    end: string;
}

/** API exposed by the preload script as `window.owa`. */
export interface CalendarSelection {
    /** Local calendar date, YYYY-MM-DD. */
    day?: string;
    eventId?: string;
}
