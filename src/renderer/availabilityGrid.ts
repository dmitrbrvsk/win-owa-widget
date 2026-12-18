import { type RefObject, useEffect, useMemo } from 'react';

import {
    availabilityFromEvents,
    type AvailabilityGrid,
    buildGrid,
    type GridOptions,
} from '../shared/availability';
import { emailKey } from '../shared/email';
import { type AvailabilityResult, type CalendarEvent } from '../shared/types';

interface GridInput extends GridOptions {
    result: AvailabilityResult | null;
    events: readonly CalendarEvent[];
    windowStart: number;
    windowEnd: number;
    now: Date;
    /** Last successful calendar sync; null means there is no reliable local coverage. */
    fallbackSync?: string | null;
    requestedEmails?: readonly string[];
}

export function useAvailabilityGrid({
    result,
    events,
    windowStart,
    windowEnd,
    now,
    workdayStartHour,
    workdayEndHour,
    showWeekends,
    fallbackSync,
    requestedEmails,
}: GridInput): { grid: AvailabilityGrid; today: number } {
    // Coverage changes at local midnight, not on every clock tick. Resolve the zone on each
    // render too: changing the system zone can affect the week even at the same UTC offset.
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    const localDay = useMemo(() => ({ today, timeZone }), [today, timeZone]);
    const grid = useMemo(() => {
        const fallback = () => {
            const date = fallbackSync ? new Date(fallbackSync) : new Date(localDay.today);
            if (fallbackSync === null) return { email: 'me', digits: '', failed: true };
            return availabilityFromEvents(events, windowStart, windowEnd, date, 'me');
        };
        const me = result?.self ?? fallback();
        const selfKey = result?.self ? emailKey(result.self.email) : undefined;
        const others = (result?.people ?? []).filter((p) => emailKey(p.email) !== selfKey);
        const seen = new Set(others.map((p) => emailKey(p.email)));
        // Missing rows are unknown, not implicitly free. The server contract normally returns one row per request.
        for (const email of requestedEmails ?? []) {
            const key = emailKey(email);
            if (key !== selfKey && !seen.has(key)) {
                others.push({ email, digits: '', failed: true });
                seen.add(key);
            }
        }
        return buildGrid(windowStart, windowEnd, [{ ...me, self: true }, ...others], {
            workdayStartHour,
            workdayEndHour,
            showWeekends,
        });
    }, [
        result,
        events,
        windowStart,
        windowEnd,
        workdayStartHour,
        workdayEndHour,
        showWeekends,
        localDay,
        fallbackSync,
        requestedEmails,
    ]);
    return { grid, today };
}

export function useAvailabilityGridScroll(
    scroller: RefObject<{ scrollLeft: number } | null>,
    grid: AvailabilityGrid,
    today: number,
    cellWidth: number,
): void {
    const { days } = grid;
    const geometry = days.map((d) => `${d.date}:${d.first}:${d.count}`).join('|');
    const day = days.find((d) => d.date === today);
    const initialLeft = day ? Math.max(0, day.first * cellWidth - cellWidth * 2) : 0;

    // Reposition for a new week, local day or column layout. Refreshed people/status data
    // recreates days too, so array identity must not replace a user's manual position.
    useEffect(() => {
        const el = scroller.current;
        // eslint-disable-next-line react-hooks/immutability -- The ref points to a mutable DOM scroller, not component data.
        if (el) el.scrollLeft = initialLeft;
    }, [scroller, grid.windowStart, grid.windowEnd, today, geometry, initialLeft, cellWidth]);
}
