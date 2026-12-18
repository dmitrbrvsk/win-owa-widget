// Read-only schedule statistics: hours, share of working time, busiest day and top people.
import { checkKeys, optionalInt, periodRange } from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import { meetingStats, type StatsWorkday } from '../../shared/stats';
import { oneLine } from '../../shared/text';
import { type CalendarEvent } from '../../shared/types';

import { type ToolContext } from './toolbox';
import { detailsVisible, toolMetadata } from './toolCommon';
import { type NewToolDeps } from './toolTypes';

function round(value: number, digits: number): number {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
}

/** People names come from organizers and attendees: only meetings whose details are visible count. */
function peopleOf(
    events: readonly CalendarEvent[],
    ctx: ToolContext,
    period: { from: number; to: number },
    workday: StatsWorkday,
) {
    if (ctx.view.privacyMode) return [];
    const visible = events.filter((event) => detailsVisible(event, ctx));
    if (!visible.length) return [];
    return meetingStats(
        visible,
        { kind: 'thisWeek', start: period.from, end: period.to },
        workday,
    ).people;
}

export function scheduleStats(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    checkKeys(args, ['from', 'to', 'work_start', 'work_end']);
    const clock = deps.now();
    const period = periodRange(
        args,
        {
            from: new Date(clock.getFullYear(), clock.getMonth(), clock.getDate()).getTime(),
            to: new Date(clock.getFullYear(), clock.getMonth(), clock.getDate() + 7).getTime(),
        },
        60 * 86_400_000,
    );
    const workStart = optionalInt(args, 'work_start', 0, 23) ?? 9;
    const workEnd = optionalInt(args, 'work_end', 1, 24) ?? 18;
    if (workEnd <= workStart)
        throw new McpToolError('invalid_argument', 'work_end must be later than work_start');
    const workday: StatsWorkday = { workdayStartHour: workStart, workdayEndHour: workEnd };
    const stats = meetingStats(
        ctx.view.events,
        { kind: 'thisWeek', start: period.from, end: period.to },
        workday,
    );
    return {
        totals: {
            meetings: stats.meetings,
            meeting_hours: round(stats.hours, 2),
            busy_hours: round(stats.busyHours, 2),
            work_hours: round(stats.workHours, 2),
            busy_work_hours: round(stats.busyWorkHours, 2),
            meeting_share_of_work_time: round(stats.shareOfWork, 2),
            free_work_hours: round(stats.freeWorkHours, 2),
            avg_meeting_minutes: round(stats.avgMinutes, 1),
            back_to_back: stats.backToBack,
            all_day_meetings: stats.allDayMeetings,
        },
        longest_day: stats.longestDay
            ? {
                  date: new Date(stats.longestDay.date).toISOString(),
                  hours: round(stats.longestDay.hours, 2),
                  meetings: stats.longestDay.meetings,
              }
            : null,
        people: peopleOf(ctx.view.events, ctx, period, workday)
            .slice(0, 10)
            .map((p) => ({
                name: oneLine(p.name, 120),
                hours: round(p.hours, 2),
                meetings: p.meetings,
            })),
        platforms: stats.platforms.map((p) => ({
            platform: p.platform,
            hours: round(p.hours, 2),
            meetings: p.meetings,
        })),
        metadata: toolMetadata(ctx),
    };
}
