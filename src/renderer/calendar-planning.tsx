import * as React from 'react';
import { useState } from 'react';

import { type Span } from '../shared/free-time';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import { ReschedulePreview } from './calendar-drag';
import { useI18n } from './hooks';
import { WeeklyFocus } from './weekly-focus';

export function useCalendarPlanning(snap: Snapshot, day: Date, now: Date) {
    const { lang } = useI18n(snap);
    const [weeklyFocus, setWeeklyFocus] = useState(false);
    const [proposal, setProposal] = useState<{ event: CalendarEvent; span: Span } | null>(null);
    const proposeTime = (event: CalendarEvent, span: Span) => {
        setWeeklyFocus(false);
        setProposal({ event, span });
    };
    return {
        openWeekly: () => setWeeklyFocus(true),
        proposeTime,
        dialogs: (
            <React.Fragment>
                {weeklyFocus && (
                    <WeeklyFocus
                        key={snap.selectedAccountId ?? snap.participantGroups.account}
                        snap={snap}
                        day={day}
                        now={now}
                        onClose={() => setWeeklyFocus(false)}
                        onReplace={proposeTime}
                    />
                )}
                {proposal && (
                    <ReschedulePreview
                        event={proposal.event}
                        span={proposal.span}
                        events={snap.events}
                        lang={lang}
                        onClose={() => setProposal(null)}
                    />
                )}
            </React.Fragment>
        ),
    };
}
