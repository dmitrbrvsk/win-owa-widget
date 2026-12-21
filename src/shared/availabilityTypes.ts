// ---------- Free time search ----------

/** What a free/busy answer says about a person during one slot. */
export type AvailabilityStatus = 'free' | 'tentative' | 'busy' | 'oof' | 'nodata';

/** A meeting in somebody's calendar, as far as the server told (the subject only when the viewer may see it). */
export interface AvailabilityEvent {
    /** ISO 8601 instants. */
    start: string;
    end: string;
    status: AvailabilityStatus;
    /** Cleaned and clipped; absent when the server sent no details (or the meeting is private). */
    subject?: string;
}

export interface PersonAvailability {
    /** Lower-case SMTP address the answer is for. */
    email: string;
    /**
     * One character per slot from the start of the window: 0 free, 1 tentative, 2 busy, 3 out of
     * office, 4 no data (any other character is read as no data).
     */
    digits: string;
    /** The server could not answer for this mailbox (no permission, not found, …): `digits` is then all "no data". */
    failed?: boolean;
    /** The server's error code for a failed mailbox, reduced to plain characters. */
    error?: string;
    events?: AvailabilityEvent[];
}

export interface AvailabilityRequest {
    /** SMTP addresses of the other people (at most 20); the signed-in user's own mailbox is added by the main process. */
    emails: string[];
    /** ISO 8601 instants; the window is at most 14 days. */
    start: string;
    end: string;
}

export interface AvailabilityResult {
    start: string;
    end: string;
    /** Minutes per character of `digits`. */
    slotMinutes: number;
    /** The signed-in user's own mailbox, when its address could be determined and the server answered for it. */
    self?: PersonAvailability;
    /** One entry per requested address, in the same order. */
    people: PersonAvailability[];
}
