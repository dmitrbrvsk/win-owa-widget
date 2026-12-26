import { type CalendarEvent, type EventAttendee, type EventDetails } from '../shared/types';

import { RequestGate } from './limits';

const MAX_CACHED_MEETINGS = 200;
type CachedAttendees = Map<string, { changeKey: string; attendees: EventAttendee[] }>;

export class AttendeeSearch {
    private readonly gate = new RequestGate(1, 120, 10 * 60_000);
    private cache: CachedAttendees = new Map();

    clear() {
        // A request still in flight can only populate the discarded cache.
        this.cache = new Map();
    }

    async load(
        { id, changeKey }: CalendarEvent,
        fetch: (gate: RequestGate) => Promise<EventDetails>,
    ): Promise<EventAttendee[]> {
        const { cache } = this;
        const cached = cache.get(id);
        if (cached && cached.changeKey === changeKey) return cached.attendees;
        const { attendees } = await fetch(this.gate);
        if (!changeKey) return attendees;
        cache.delete(id);
        if (cache.size >= MAX_CACHED_MEETINGS) {
            const oldest = cache.keys().next();
            if (!oldest.done) cache.delete(oldest.value);
        }
        cache.set(id, { changeKey, attendees });
        return attendees;
    }
}
