import { mailAvailable } from '../shared/mail-target';
import { meetingLetter } from '../shared/meeting-letter';
import { type CalendarEvent, type EventDetails, type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';
import { type ShowToast } from './toast';

/** Opens a new letter in the mail window, addressed to the people of the meeting. */
export function WriteParticipants({
    snap,
    event,
    details,
    ru,
    toast,
}: {
    snap?: Snapshot;
    event: CalendarEvent;
    details: EventDetails | null;
    ru: boolean;
    toast: ShowToast;
}) {
    const letter = snap && details && mailAvailable(snap.settings) && meetingLetter(event, details);
    if (!letter) return null;
    return (
        <div className='action-row'>
            <button
                type='button'
                className='btn compact'
                onClick={() => {
                    void api
                        .openMail({ accountId: event.accountId, compose: letter })
                        .catch((e) => toast(ipcMessage(e)));
                }}
            >
                <Icon name='mail' size={14} />
                {ru ? 'Написать участникам' : 'Write to participants'}
            </button>
        </div>
    );
}
