import { clipboard } from 'electron';

import { shareRequest, shareTime } from '../shared/share-time';
import { SlotWatches, type WatchAction, type WatchRow } from '../shared/slot-watch';
import {
    type AppSettings,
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
                    void run({ kind, id: row.id, offered: row.found }).catch(() => {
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

export async function quickCopy(
    settings: AppSettings,
    ru: boolean,
    valid: () => boolean,
    load: (req: AvailabilityRequest) => Promise<AvailabilityResult>,
) {
    if (settings.privacyMode) return;
    const request = shareRequest(new Date(), 2);
    let title = ru ? 'Нет свободных окон' : 'No free time';
    try {
        const result = await load(request);
        if (!valid()) return;
        const text = shareTime(
            result,
            {
                ...settings,
                ru,
                minutes: 30,
                zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
                showWeekends: true,
            },
            new Date(),
        );
        if (text) {
            await clipboard.writeText(text);
            title = ru ? 'Свободное время скопировано' : 'Availability copied';
        }
    } catch {
        title = ru ? 'Не удалось скопировать время' : 'Could not copy availability';
    }
    showToast({ title, body: '', buttons: [] }, {}, { silent: true });
}
