/** Creating "the meeting that has just begun" is ordinary; anything older is worth a second look. */
const GRACE_MS = 5 * 60_000;

/** A warning line when the meeting starts in the past, for the invitation review and the native dialogs. */
export function pastStartNotice(start: string, ru: boolean, now = Date.now()): string[] {
    if (Date.parse(start) >= now - GRACE_MS) return [];
    return [ru ? 'Время начала встречи уже прошло' : 'The meeting start time has already passed'];
}
