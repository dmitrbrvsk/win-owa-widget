import { localCalendarRange } from '../shared/availability';
import { isEffectivelyCancelled } from '../shared/events';
import { type CreateMeetingInput } from '../shared/types';

import { type CalendarAccounts } from './calendar-accounts';
import { type CalendarService } from './calendar-service';

/** Check the exact intervals against every calendar, including hidden accounts. */
export async function checkFocusAvailability(
    accounts: CalendarAccounts | undefined,
    selected: CalendarService,
    plan: readonly CreateMeetingInput[],
): Promise<void> {
    const calendars = accounts
        ? accounts.summaries().map((account) => accounts.calendar(account.id))
        : [selected];
    // parseFocusPlan has validated, sorted and bounded the blocks to one week.
    const request = { start: plan[0].start, end: plan.at(-1)!.end };
    const unavailable = 'Время занято или занятость неизвестна: пересчитайте план';
    const range = localCalendarRange(new Date());
    if (!calendars.length || Date.parse(request.end) > range.end.getTime())
        throw new Error(unavailable);
    const views = await Promise.all(
        calendars.map((calendar) =>
            calendar.demo ? Promise.resolve(calendar.events) : calendar.statsEvents(request),
        ),
    );
    const spans = plan.map(({ start, end }) => ({
        start: Date.parse(start),
        end: Date.parse(end),
    }));
    if (spans[0].start <= Date.now()) throw new Error(unavailable);
    for (const events of views) {
        for (const event of events) {
            if (
                event.showAs === 'free' ||
                event.responseType === 'declined' ||
                isEffectivelyCancelled(event)
            )
                continue;
            const start = Date.parse(event.start);
            const end = Date.parse(event.end);
            if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
                throw new Error(unavailable);
            if (end > start && spans.some((block) => start < block.end && end > block.start))
                throw new Error(unavailable);
        }
    }
}
