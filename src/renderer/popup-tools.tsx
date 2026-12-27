// The secondary cards of the popup: folded, so that the day below them keeps its height.
import { calendarDayLoaded } from '../shared/productivity';

import { FavoriteColleagues } from './favorite-colleagues';
import { Favorites } from './favorites';
import { FocusTime } from './focus-time';
import { Icon } from './icons';
import { PopupInvitations } from './invitation-group';
import { PopupMail } from './popup-mail';
import { DailyBriefing } from './productivity';
import { type usePopup } from './use-popup';

type ScheduleProps = ReturnType<typeof usePopup>['popupSchedule'];

type Props = Pick<
    ScheduleProps,
    | 'snap'
    | 't'
    | 'lang'
    | 'now'
    | 'day'
    | 'isToday'
    | 'invites'
    | 'invitesOpen'
    | 'setInvitesOpen'
    | 'setOpen'
    | 'showEvent'
    | 'toast'
> & {
    /** Meetings a favorite may come from: without the one the banner already shows. */
    events: ScheduleProps['shownEvents'];
};

export function PopupTools({
    snap,
    t,
    lang,
    now,
    day,
    isToday,
    events,
    invites,
    invitesOpen,
    setInvitesOpen,
    setOpen,
    showEvent,
    toast,
}: Props) {
    return (
        <div className='popup-tools'>
            {invites.length > 0 && (
                <div className='invites'>
                    <button
                        type='button'
                        className='invites-head'
                        aria-label={`${t.invitations} ${invites.length}`}
                        onClick={() => setInvitesOpen((v) => !v)}
                        aria-expanded={invitesOpen}
                    >
                        <Icon name='mail' size={16} color='var(--accent)' />
                        <span className='grow'>{t.invitationsShort}</span>
                        <span className='count tnum'>{invites.length}</span>
                        <Icon name={invitesOpen ? 'chevU' : 'chevD'} size={14} />
                    </button>
                    {invitesOpen && (
                        <PopupInvitations
                            invites={invites}
                            events={snap.events}
                            now={now}
                            lang={lang}
                            setOpen={setOpen}
                        />
                    )}
                </div>
            )}

            <PopupMail snap={snap} lang={lang} onError={toast} />

            <Favorites events={events} now={now} lang={lang} onOpen={showEvent} />
            {!snap.settings.privacyMode && snap.sync.phase !== 'notConfigured' && (
                <FavoriteColleagues key={snap.participantGroups.account} snap={snap} />
            )}
            {isToday && <DailyBriefing snap={snap} now={now} compact />}
            {calendarDayLoaded(day, snap) && (
                <FocusTime snap={snap} day={day} now={now} onError={toast} collapsible />
            )}
        </div>
    );
}
