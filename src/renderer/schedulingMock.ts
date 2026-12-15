import { demoAvailability, demoDetails } from '../main/demo';
import { alternatives } from '../shared/alternatives';
import { type ScheduleApi, SlotWatches } from '../shared/slotWatch';
import { type CreateMeetingPrefill, type Snapshot } from '../shared/types';

export function mockScheduling(
    snapshot: () => Snapshot,
    showDraft: (input: CreateMeetingPrefill) => void,
): ScheduleApi {
    const watches = new SlotWatches();
    return {
        alternativeTimes: async (id) => {
            const { events, settings } = snapshot();
            const event = events.find((e) => e.id === id);
            if (!event || settings.privacyMode) throw new Error('Missing event');
            return alternatives({
                event,
                events,
                attendees: demoDetails(event).attendees,
                from: settings.workdayStartHour,
                until: settings.workdayEndHour,
                now: new Date(),
                load: async (request) => demoAvailability(request),
            });
        },
        watchSlots: (action, source) =>
            watches.run(source ?? '', action, {
                valid: () => !snapshot().settings.privacyMode,
                load: async (request) => demoAvailability(request),
                notify: () => {},
                draft: showDraft,
            }),
    };
}
