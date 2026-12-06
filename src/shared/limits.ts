// Sizes the window and the main process must agree on, kept apart from the code that validates them
// so the page can show a counter without carrying the validators.

/** Total calendar events after combining date ranges, including those saved for offline use. */
export const MAX_CALENDAR_EVENTS = 12_000;

/** A comment to an organizer is a few lines, not a letter. */
export const MAX_REPLY_COMMENT = 1000;
/** A personal note on one meeting. */
export const MAX_NOTE = 5000;
