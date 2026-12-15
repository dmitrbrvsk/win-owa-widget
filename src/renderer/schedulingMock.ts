import { demoAvailability } from '../main/demo';
import { type ScheduleApi,SlotWatches } from '../shared/slotWatch';
import { type CreateMeetingPrefill,type Snapshot } from '../shared/types';

export function mockScheduling(
    snapshot: () => Snapshot,
    showDraft: (input: CreateMeetingPrefill) => void,
): ScheduleApi {
    const watches = new SlotWatches();
    return {
        watchSlots: (action, source) =>
            watches.run(source ?? '', action, {
                valid: () => !snapshot().settings.privacyMode,
                load: async (request) => demoAvailability(request),
                notify: () => {},
                draft: showDraft,
            }),
    };
}
