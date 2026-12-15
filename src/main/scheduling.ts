import { SlotWatches, type WatchAction, type WatchRow } from '../shared/slotWatch';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type CreateMeetingPrefill,
} from '../shared/types';

import { showToast } from './toasts';

export interface SchedulingContext {
    id?: string;
    valid: () => boolean;
    allowed: () => boolean;
    ru: boolean;
    load: (request: AvailabilityRequest) => Promise<AvailabilityResult>;
    draft: (input: CreateMeetingPrefill) => void;
    show: () => void;
}

export const watches = new SlotWatches();

export function watchCommand(context: SchedulingContext, action: WatchAction) {
    const { id, valid, allowed, ru, show } = context;
    const run = (command: WatchAction): Promise<WatchRow[]> =>
        watches.run(id ?? '', command, {
            ...context,
            notify: (row) => {
                if (!row.found || !allowed()) return;
                const when = new Date(row.found).toLocaleString(ru ? 'ru-RU' : 'en-GB', {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                });
                const act = (kind: 'draft' | 'skip') => {
                    if (!valid() || !allowed()) return;
                    void run({ kind, id: row.id }).catch(() => {
                        if (valid()) show();
                    });
                };
                showToast(
                    {
                        title: ru ? 'Нашлось общее время' : 'A time opened up',
                        body: `${when} · ${row.minutes}${ru ? ' мин' : ' min'}`,
                        buttons: [
                            { id: 'open', text: ru ? 'Создать встречу' : 'Create meeting' },
                            { id: 'snooze', text: ru ? 'Пропустить' : 'Skip' },
                        ],
                    },
                    {
                        onClick: () => act('draft'),
                        onAction: (button) => act(button === 'open' ? 'draft' : 'skip'),
                    },
                    { accountId: id, group: `slot-${row.id}` },
                );
            },
        });
    return run(action);
}
