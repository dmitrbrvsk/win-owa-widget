import { demoAvailability, demoStatsEvents } from '../main/demo';
import { statsCsv } from '../shared/statsCsv';
import { type OwaApi } from '../shared/types';

import { type DemoText, localizedAvailability, localizedEvent } from './browserDemoCopy';

export function mockReportsApi(
    privacy: () => boolean,
    text: DemoText,
): Pick<OwaApi, 'getAvailability' | 'getStatsEvents' | 'exportMeetingStats'> {
    return {
        getAvailability: async (r) => {
            if (privacy()) throw new Error('Availability unavailable in privacy mode');
            const result = demoAvailability(r);
            return {
                ...result,
                self: result.self && localizedAvailability(result.self, text),
                people: result.people.map((person) => localizedAvailability(person, text)),
            };
        },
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
