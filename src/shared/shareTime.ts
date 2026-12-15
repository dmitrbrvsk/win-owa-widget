import { buildGrid, SLOT_MINUTES } from './availability';
import { addDays, startOfDay } from './events';
import { type AvailabilityResult } from './types';

export function shareRequest(now: Date, days: number) {
    const start = startOfDay(now);
    return { start: start.toISOString(), end: addDays(start, days).toISOString(), emails: [] };
}
interface ShareSettings {
    workdayStartHour: number;
    workdayEndHour: number;
    showWeekends: boolean;
    minutes: number;
    zone: string;
    ru: boolean;
}
/** Only output time ranges. Never include event titles, attendee names, account labels or subjects. */
export function shareTime(result: AvailabilityResult, settings: ShareSettings, now: Date) {
    if (!result.self || result.self.failed || result.slotMinutes !== SLOT_MINUTES) return '';
    const { minutes, zone, ru } = settings;
    const grid = buildGrid(
        Date.parse(result.start),
        Date.parse(result.end),
        [{ ...result.self, self: true }],
        settings,
    );
    const locale = ru ? 'ru-RU' : 'en-GB';
    const day = new Intl.DateTimeFormat(locale, {
        timeZone: zone,
        weekday: 'short',
        day: 'numeric',
        month: 'short',
    });
    const clock = new Intl.DateTimeFormat(locale, {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    });
    const spans: Array<{ start: number; end: number; day: number }> = [];
    for (const slot of grid.slots) {
        if (slot.start < now.getTime() || result.self.digits[slot.digit] !== '0') continue;
        const last = spans.at(-1);
        if (last && last.day === slot.day && last.end === slot.start) last.end = slot.end;
        else spans.push({ ...slot });
    }
    const lines = spans
        .filter((s) => s.end - s.start >= minutes * 60000)
        .map(({ start, end }) => {
            const until = day.format(start) === day.format(end) ? '' : day.format(end) + ' ';
            return (
                day.format(start) + ' · ' + clock.format(start) + '–' + until + clock.format(end)
            );
        });
    if (!lines.length) return '';
    return [(ru ? 'Могу встретиться' : 'I am available') + ' (' + zone + ')', ...lines].join('\n');
}
