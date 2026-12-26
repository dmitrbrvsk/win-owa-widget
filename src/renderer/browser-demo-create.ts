import * as demo from '../main/demo';
import { type CreateMeetingPrefill, type OwaApi } from '../shared/types';

import { demoCreatePrefill } from './browser-demo-fixtures';

const delay = (ms: number) =>
    new Promise<void>((r) => {
        setTimeout(r, ms);
    });

export function demoCreate(params: URLSearchParams, text: (label: string) => string) {
    let prefill: CreateMeetingPrefill | null = null;
    const prefillListeners = new Set<(value: CreateMeetingPrefill) => void>();

    const showDraft = (input?: CreateMeetingPrefill) => {
        prefill = input ?? null;
        for (const cb of prefillListeners) cb(prefill ?? {});
        location.hash = '#/create';
    };
    const actions: Pick<
        OwaApi,
        | 'openCreateMeeting'
        | 'getCreatePrefill'
        | 'onCreatePrefill'
        | 'resolvePeople'
        | 'createMeeting'
    > = {
        openCreateMeeting: async (input) => showDraft(input),
        // `?prefill=1` opens the form as if the availability grid had picked a slot; `?error=create` and `?cancel=1` rehearse the other outcomes.
        getCreatePrefill: async () => {
            if (prefill) return prefill;
            return demoCreatePrefill(params, text);
        },
        onCreatePrefill: (cb) => {
            prefillListeners.add(cb);
            return () => {
                prefillListeners.delete(cb);
            };
        },
        resolvePeople: async (q) => {
            await delay(150);
            return demo.demoPeople(q, text);
        },
        createMeeting: async (input) => {
            await delay(700);
            if (params.get('error') === 'create')
                throw new Error(text('Exchange не принял адреса получателей. Проверьте их'));
            if (params.get('cancel')) return { status: 'cancelled' };
            const invited = input.requiredAttendees.length + input.optionalAttendees.length;
            return { status: 'created', invited };
        },
    };
    return { actions, showDraft };
}
