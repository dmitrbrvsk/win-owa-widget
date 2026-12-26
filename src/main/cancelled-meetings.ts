import { type CalendarEvent } from '../shared/types';

import { OwaError } from './owa/errors';
import { type CalendarRuntime } from './calendar-runtime';

export const STALE_MEETING_MESSAGE =
    'Встреча изменилась. Обновите календарь и откройте встречу заново';

function stopRemoval(error: unknown) {
    return (
        error instanceof OwaError &&
        (error.kind !== 'server' || error.status === 429 || error.status === 503)
    );
}

/** Removes the approved cancelled meetings one by one and returns the ids that Exchange confirmed. */
export async function removeCancelledMeetings(
    runtime: CalendarRuntime,
    events: CalendarEvent[],
    check: () => void,
) {
    const { generation } = runtime;
    const removed = new Set<string>();
    const changedSeries = new Set<string>();
    for (const event of events) {
        // Removing one occurrence gives the rest of its series new change keys. That is our own
        // change: the others only have to be still cancelled, not unchanged.
        const ownChange = !!event.seriesId && changedSeries.has(event.seriesId);
        const verify = () => {
            check();
            runtime.assertGeneration(generation);
            const current = runtime.find(event.id);
            if (
                !event.changeKey ||
                !current.isCancelled ||
                (!ownChange && current.changeKey !== event.changeKey)
            )
                throw new Error(STALE_MEETING_MESSAGE);
        };
        try {
            verify();
            if (!runtime.demo) {
                // eslint-disable-next-line no-await-in-loop -- Verify each version and remove serially; never replay the batch.
                await runtime.request((client) =>
                    client.deleteCancelled(
                        event.id,
                        ownChange ? undefined : event.changeKey,
                        verify,
                    ),
                );
            }
            removed.add(event.id);
            if (event.seriesId) changedSeries.add(event.seriesId);
            runtime.removedDuringSync.add(event.id);
        } catch (error) {
            runtime.assertGeneration(generation);
            if (runtime.settings.privacyMode || stopRemoval(error)) break;
        }
    }
    return removed;
}
