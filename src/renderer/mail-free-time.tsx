import { useState } from 'react';

import { freeTimeDays } from '../shared/mail-free-time';
import { shareRequest, shareTime } from '../shared/share-time';
import { type AvailabilityResult, type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';

const MIN_MINUTES = 30;

/** Why there is no text. Time nobody could read is not the same as a full calendar. */
function reason({ self }: AvailabilityResult, en: boolean) {
    if (!self || self.failed || self.digits.includes('4'))
        return en ? 'Could not read your calendar' : 'Не удалось получить вашу занятость';
    return en ? 'No free time found' : 'Свободных окон не найдено';
}

/** The free intervals of the next five working days as text: no titles, names or account labels. */
export function FreeTimeButton({
    snap,
    en,
    disabled,
    onText,
    onError,
}: {
    snap: Snapshot;
    en: boolean;
    disabled: boolean;
    onText: (text: string) => void;
    onError: (message: string) => void;
}) {
    const [loading, setLoading] = useState(false);
    async function load() {
        setLoading(true);
        onError('');
        try {
            const { workdayStartHour, workdayEndHour } = snap.settings;
            const days = freeTimeDays(new Date(), workdayEndHour);
            const result = await api.getAvailability(
                shareRequest(new Date(), days),
                snap.selectedAccountId,
            );
            const text = shareTime(
                result,
                {
                    workdayStartHour,
                    workdayEndHour,
                    showWeekends: false,
                    minutes: MIN_MINUTES,
                    zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
                    ru: !en,
                },
                new Date(),
            );
            if (text) onText(text);
            else onError(reason(result, en));
        } catch (e) {
            onError(ipcMessage(e));
        } finally {
            setLoading(false);
        }
    }
    const idle = en ? 'Insert free time' : 'Вставить свободное время';
    return (
        <div>
            <button
                type='button'
                className='btn compact'
                disabled={disabled || loading}
                onClick={load}
            >
                {loading ? (en ? 'Reading your calendar…' : 'Читаю календарь…') : idle}
            </button>
        </div>
    );
}
