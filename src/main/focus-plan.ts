import { type FocusPlanResult } from '../shared/calendar-planning';
import { parseFocusPlan } from '../shared/focus-plan';
import { type CreateMeetingInput } from '../shared/types';

import { type MeetingGate } from './meeting-gate';

export interface FocusPlanDeps {
    check: () => void;
    available: (plan: CreateMeetingInput[]) => Promise<void>;
    confirm: (plan: CreateMeetingInput[]) => Promise<boolean>;
    create: (meeting: CreateMeetingInput) => Promise<void>;
}

/** Stop on the first failure. Never replay a batch whose delivery may have succeeded. */
export async function reserveFocusPlan(
    gate: MeetingGate,
    raw: unknown,
    deps: FocusPlanDeps,
): Promise<FocusPlanResult> {
    const result = await gate.run(async () => {
        deps.check();
        const plan = parseFocusPlan(raw);
        await deps.available(plan);
        deps.check();
        return {
            recipients: 0,
            cost: plan.length,
            confirm: () => deps.confirm(plan),
            deliver: async () => {
                deps.check();
                // The native dialog may have been open for several minutes.
                await deps.available(plan);
                deps.check();
                let created = 0;
                let attempted = 0;
                let uncertain = false;
                for (const meeting of plan) {
                    try {
                        deps.check();
                        attempted += 1;
                        uncertain = true;
                        // eslint-disable-next-line no-await-in-loop -- Send calendar writes serially so the first uncertain delivery stops the batch.
                        await deps.create(meeting);
                        created += 1;
                        uncertain = false;
                    } catch {
                        break;
                    }
                }
                return {
                    status: 'focusPlan' as const,
                    invited: 0 as const,
                    result: {
                        status:
                            created === plan.length ? ('created' as const) : ('partial' as const),
                        created,
                        attempted,
                        total: plan.length,
                        ...(uncertain ? { uncertain: true } : {}),
                    },
                };
            },
        };
    });
    if (result.status === 'focusPlan') return result.result;
    return { status: 'cancelled', created: 0, attempted: 0, total: 0 };
}
