import { attendance, responseText } from '../shared/attendance';
import { isEffectivelyCancelled } from '../shared/events';
import { type CalendarEvent, type EventDetails } from '../shared/types';

interface CheckHost {
    events: () => CalendarEvent[];
    /** undefined disables checks, an empty array tracks all required attendees without highlighting anyone. */
    critical: (event: CalendarEvent) => string[] | undefined;
    details: (event: CalendarEvent) => Promise<EventDetails>;
    notify: (event: CalendarEvent, text: string) => void;
    ru: () => boolean;
}

function due(event: CalendarEvent, now: number) {
    const time = Date.parse(event.start) - now;
    return (
        event.isOrganizer &&
        !event.isAllDay &&
        !isEffectivelyCancelled(event) &&
        time > 0 &&
        time <= 3_600_000
    );
}
export class AttendanceChecks {
    private running = false;
    private handled = new Map<string, number>();

    async tick(host: CheckHost) {
        if (this.running) return;
        this.running = true;
        try {
            const now = Date.now();
            for (const [key, until] of this.handled) if (until <= now) this.handled.delete(key);
            const event = host
                .events()
                .find(
                    (e) =>
                        due(e, now) &&
                        !this.handled.has(e.id + e.start) &&
                        host.critical(e) !== undefined,
                );
            if (!event) return;
            const key = event.id + event.start;
            this.handled.set(key, now + 120_000);
            const { attendees } = await host.details(event);
            const fresh = host
                .events()
                .find(
                    (e) =>
                        e.id === event.id &&
                        e.start === event.start &&
                        e.changeKey === event.changeKey,
                );
            if (!fresh || !due(fresh, Date.now())) return;
            const keys = host.critical(fresh);
            if (!keys) return;
            const data = attendance(attendees, keys);
            if (data.declined || data.tentative || data.pending)
                host.notify(fresh, responseText(data, host.ru()));
            this.handled.set(key, Date.parse(event.start));
        } catch {
            // A failed refresh must not be interpreted as a missing response. Retry on a later tick.
        } finally {
            this.running = false;
        }
    }
}
