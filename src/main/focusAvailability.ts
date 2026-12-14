import { availabilityFromEvents, SLOT_MINUTES } from '../shared/availability';
import { type AvailabilityRequest, type AvailabilityResult } from '../shared/types';

import { type CalendarAccounts } from './calendarAccounts';
import { mergeOwnBusy } from './calendarAvailability';
import { type CalendarService } from './calendarService';

/** A write needs fresh calendar views, including when Exchange cannot resolve the user's mailbox. */
export async function freshFocusAvailability(
    accounts: CalendarAccounts | undefined,
    selected: CalendarService,
    request: AvailabilityRequest,
): Promise<AvailabilityResult> {
    const calendars = accounts
        ? accounts.summaries().map((account) => accounts.calendar(account.id))
        : [selected];
    const views = await Promise.all(calendars.map((calendar) => calendar.statsEvents(request)));
    const start = Date.parse(request.start);
    const end = Date.parse(request.end);
    const slots = Math.ceil((end - start) / (SLOT_MINUTES * 60_000));
    const busy = views.map(
        (events) =>
            availabilityFromEvents(
                events.map((event) =>
                    event.isAllDay && event.showAs === undefined
                        ? { ...event, showAs: 'busy' as const }
                        : event,
                ),
                start,
                end,
                new Date(),
                'me',
            ).digits,
    );
    return {
        start: request.start,
        end: request.end,
        slotMinutes: SLOT_MINUTES,
        people: [],
        self: { email: 'me', digits: mergeOwnBusy(busy, slots), events: [] },
    };
}
