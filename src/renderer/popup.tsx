import { calendarDateValue } from '../shared/calendar';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { CommandPalette } from './command-palette';
import { Detail } from './detail';
import { ipcMessage } from './hooks';
import { PopupFooter } from './popup-footer';
import { PopupHeader } from './popup-header';
import { PopupSchedule } from './popup-schedule';
import { usePopup } from './use-popup';

export function Popup({ snap }: { snap: Snapshot }) {
    const {
        palette,
        now,
        setPalette,
        toast,
        showEvent,
        open,
        day,
        setToastMsg,
        shownEvents,
        t,
        lang,
        setOpen,
        join,
        toastMsg,
        popupHeader,
        popupSchedule,
        popupFooter,
    } = usePopup(snap);
    return (
        <div className='popup'>
            <PopupHeader {...popupHeader} />
            <div className='popup-body'>
                <div className='popup-scroll scroll'>
                    <PopupSchedule {...popupSchedule} />
                </div>

                <PopupFooter {...popupFooter} />
            </div>

            {palette && (
                <CommandPalette
                    snap={snap}
                    now={now}
                    onClose={() => setPalette(false)}
                    onError={toast}
                    onEvent={showEvent}
                />
            )}
            {open && (
                <Detail
                    hours={snap.settings}
                    now={now}
                    snap={snap}
                    account={snap.participantGroups.account}
                    onExpand={() => {
                        void api
                            .openCalendar({ day: calendarDateValue(day), eventId: open.id })
                            .catch((e) => setToastMsg(ipcMessage(e)));
                    }}
                    event={
                        shownEvents.find((e) => e.id === open.id) ??
                        snap.events.find((e) => e.id === open.id) ??
                        open
                    }
                    events={snap.events}
                    t={t}
                    lang={lang}
                    onClose={() => setOpen(null)}
                    onJoin={join}
                    toast={toast}
                />
            )}
            {toastMsg && (
                <div className='toast' role='status'>
                    {toastMsg}
                </div>
            )}
        </div>
    );
}
