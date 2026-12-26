import { currentChanges } from '../shared/change-center';

import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';
import { type usePopup } from './use-popup';

export function ChangeButton({
    snap,
    now,
    lang,
    toast,
}: Pick<ReturnType<typeof usePopup>['popupSchedule'], 'snap' | 'now' | 'lang' | 'toast'>) {
    const count =
        currentChanges(snap.calendarChanges ?? [], snap.events, now).length +
        (snap.hiddenCalendarChanges ?? 0);
    if (!count || snap.settings.privacyMode) return null;
    return (
        <button
            className='invites-head'
            type='button'
            onClick={() => {
                void api.openChanges().catch((e) => toast(ipcMessage(e)));
            }}
        >
            <Icon name='clock' size={16} color='var(--accent)' />
            <span className='grow'>
                {lang === 'ru' ? 'Изменения календаря' : 'Calendar changes'}
            </span>
            <span className='count tnum'>{count}</span>
        </button>
    );
}
