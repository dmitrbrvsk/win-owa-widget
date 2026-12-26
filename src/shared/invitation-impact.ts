import { LUNCH, weekStart } from './availability-slots';
import { addDays, sameDay, startOfDay } from './events';
import { busySpans, freeWindows, longStretch, spanMinutes, workdaySpan } from './free-time';
import { type Workday } from './timeline';
import { type CalendarEvent } from './types';

function load(events: CalendarEvent[], days: Date[], hours: Workday) {
    let busy = 0;
    let available = 0;
    for (const day of days) {
        const work = workdaySpan(day, hours);
        available += work.end - work.start;
        for (const span of busySpans(events, day)) {
            busy += Math.max(0, Math.min(span.end, work.end) - Math.max(span.start, work.start));
        }
    }
    return Math.round((100 * busy) / Math.max(1, available));
}

/** Unanswered invitations already count as busy in the Exchange view. Remove just this occurrence. */
export function invitationImpact(
    event: CalendarEvent,
    events: CalendarEvent[],
    hours: Workday,
    now: Date,
) {
    const day = startOfDay(new Date(event.start));
    const start = Date.parse(event.start);
    const end = Date.parse(event.end);
    if (
        event.isAllDay ||
        event.showAs === 'free' ||
        !(end > start) ||
        !sameDay(day, new Date(end - 1))
    )
        return;
    const baseline = events.filter((e) => e.id !== event.id || e.accountId !== event.accountId);
    const accepted = [...baseline, event];
    const work = workdaySpan(day, hours);
    const lunchStart = new Date(day).setMinutes(LUNCH.startMin);
    const lunchEnd = new Date(day).setMinutes(LUNCH.endMin);
    const gaps = freeWindows(baseline, day, hours, now, 1);
    const gap = gaps.find((g) => g.start <= start && g.end >= end);
    const left = gap ? spanMinutes({ start: gap.start, end: start }) : 0;
    const right = gap ? spanMinutes({ start: end, end: gap.end }) : 0;
    const stretch = longStretch(accepted, day, now, { start, end });
    const monday = weekStart(day);
    const week = Array.from({ length: 5 }, (_, i) => addDays(monday, i));
    // Edge placements preserve the largest uninterrupted block. Never infer guests' availability.
    const length = end - start;
    const edge =
        gap && left && right
            ? [gap.start, gap.end - length].find(
                  (t) =>
                      (t + length <= lunchStart || t >= lunchEnd) &&
                      t + length < addDays(day, 1).getTime(),
              )
            : undefined;
    return {
        before: load(baseline, [day], hours),
        after: load(accepted, [day], hours),
        week: [load(baseline, week, hours), load(accepted, week, hours)],
        monday,
        outside: start < work.start || end > work.end,
        lunch: start < lunchEnd && end > lunchStart,
        stretch: stretch ? spanMinutes(stretch) : 0,
        split: gap && left && right ? { left, right, total: spanMinutes(gap) } : undefined,
        alternative:
            edge === undefined
                ? undefined
                : {
                      start: new Date(edge).toISOString(),
                      end: new Date(edge + length).toISOString(),
                  },
    };
}
