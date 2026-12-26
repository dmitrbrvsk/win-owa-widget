import { demoAvailability, demoDetails, demoStatsEvents } from '../main/demo';
import { availabilityFromEvents } from '../shared/availability';
import { statsCsv } from '../shared/stats-csv';
import { teamStats } from '../shared/team-stats';
import { type AvailabilityResult, type CalendarEvent, type OwaApi } from '../shared/types';

import { type DemoText, localizedAvailability, localizedEvent } from './browser-demo-copy';

/** The own row repeats the demo calendar. Days without demo meetings are free, not unknown. */
function ownAvailability({ start, end, self }: AvailabilityResult, events: CalendarEvent[]) {
    const own = availabilityFromEvents(
        events,
        Date.parse(start),
        Date.parse(end),
        new Date(),
        self?.email ?? 'me',
    );
    return { ...own, digits: own.digits.replaceAll('4', '0') };
}

export function mockReportsApi(
    privacy: () => boolean,
    events: () => CalendarEvent[],
    text: DemoText,
): Pick<OwaApi, 'getTeamStats' | 'getAvailability' | 'getStatsEvents' | 'exportMeetingStats'> {
    return {
        getAvailability: async (r) => {
            if (privacy()) throw new Error('Availability unavailable in privacy mode');
            const result = demoAvailability(r);
            return {
                ...result,
                self: localizedAvailability(ownAvailability(result, events()), text),
                people: result.people.map((person) => localizedAvailability(person, text)),
            };
        },
        getTeamStats: async (r) =>
            teamStats(
                demoStatsEvents(r),
                r,
                async (e) => demoDetails(e).attendees,
                () => {
                    if (privacy()) throw new Error('Statistics unavailable in privacy mode');
                },
            ),
        getStatsEvents: async (r) => {
            if (privacy()) throw new Error('Statistics unavailable in privacy mode');
            return demoStatsEvents(r).map((event) => localizedEvent(event, event, text));
        },
        exportMeetingStats: async (days) => {
            if (privacy()) return false;
            const url = URL.createObjectURL(
                new Blob([statsCsv(days)], { type: 'text/csv;charset=utf-8' }),
            );
            const link = document.createElement('a');
            link.href = url;
            link.download = 'owa-meeting-insights.csv';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            return true;
        },
    };
}
