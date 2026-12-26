import { SLOT_MINUTES } from './availability-slots';
import { addDays } from './events';
import { busySpans, freeWindows } from './free-time';
import { type ParsedMeeting } from './meeting-text';
import { canSuggestFocus, hasBlockingAllDay } from './productivity';
import { confirmedSlots } from './slot-watch';
import { type AvailabilityRequest, type AvailabilityResult, type Snapshot } from './types';

const minute = 60_000;
export function meetingWindow(day: Date, emails: string[]): AvailabilityRequest {
    return { emails, start: day.toISOString(), end: addDays(day, 1).toISOString() };
}

function guestStatus(
    result: AvailabilityResult,
    request: AvailabilityRequest,
    start: number,
    end: number,
) {
    const step = SLOT_MINUTES * minute;
    const from = Date.parse(request.start);
    if (
        result.start !== request.start ||
        result.end !== request.end ||
        result.slotMinutes !== SLOT_MINUTES ||
        end > Date.parse(request.end)
    )
        return 'unknown';
    const rows = [
        result.self,
        ...request.emails.map((email) =>
            result.people.find((p) => p.email.toLowerCase() === email.toLowerCase()),
        ),
    ];
    let status: 'free' | 'unknown' = 'free';
    for (const row of rows) {
        for (let i = Math.floor((start - from) / step); i < Math.ceil((end - from) / step); i++) {
            const digit = row && !row.failed ? row.digits[i] : undefined;
            if (digit && '123'.includes(digit)) return 'busy';
            if (digit !== '0') status = 'unknown';
        }
    }
    return status;
}

export function meetingSuggestions(input: {
    parsed: ParsedMeeting;
    request: AvailabilityRequest;
    snap: Snapshot;
    now: Date;
    result?: AvailabilityResult;
}) {
    const { parsed, request, snap, now, result } = input;
    const { day, start, early, duration } = parsed;
    const { settings, events } = snap;
    const from = settings.workdayStartHour;
    const until = early ? Math.min(settings.workdayEndHour, 12) : settings.workdayEndHour;
    const work = { startHour: from, endHour: until };
    const known =
        !hasBlockingAllDay(events, day) &&
        (snap.accounts?.length ? snap.accounts : [snap.sync]).every((sync) =>
            canSuggestFocus(day, now, sync, snap.demo, settings.syncIntervalMinutes),
        );
    const length = duration * minute;
    const free = freeWindows(events, day, work, now, duration);
    const slots = result
        ? confirmedSlots(
              {
                  ...request,
                  minutes: duration,
                  from,
                  until,
                  weekends: true,
                  skipLunch: false,
                  buffer: 0,
              },
              result,
              now,
          )
        : free.map((slot) => slot.start);
    const valid = slots.filter((t) => free.some((g) => t >= g.start && t + length <= g.end));
    const canOffer = known && (!!result || request.emails.length === 0);
    const alternatives = canOffer ? valid.filter((t) => !start || t !== +start).slice(0, 3) : [];
    if (!start) return { alternatives, status: canOffer ? 'search' : 'unknown' };
    const end = +start + length;
    if (busySpans(events, day).some((g) => g.start < end && g.end > +start))
        return { alternatives, status: 'busy' };
    if (!canOffer || end > Date.parse(request.end)) return { alternatives, status: 'unknown' };
    return { alternatives, status: result ? guestStatus(result, request, +start, end) : 'free' };
}
