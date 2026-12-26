import { type EventChange } from './changes';
import { isEffectivelyCancelled } from './events';
import { type CalendarEvent } from './types';

export interface ChangeEntry {
    token: number;
    id: string;
    accountId?: string;
    kind: EventChange['kind'];
    venue?: EventChange['venue'];
    before?: Pick<CalendarEvent, 'start' | 'end' | 'isAllDay'>;
}

/** Resolve the current card, never a saved title, link, recipient or Exchange change key. */
export function currentChanges(entries: ChangeEntry[], events: CalendarEvent[], now: Date) {
    if (!entries.length) return [];
    const byId = new Map(events.map((e) => [e.id, e]));
    return entries.flatMap((entry) => {
        const event = byId.get(entry.id);
        if (
            !event ||
            Date.parse(event.end) <= now.getTime() ||
            isEffectivelyCancelled(event) !== (entry.kind === 'cancelled') ||
            (entry.kind === 'invited' && event.responseType !== 'notResponded')
        )
            return [];
        return [{ entry, event }];
    });
}
