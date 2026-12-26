import { type ReactNode, useMemo, useState } from 'react';

import { displayTitle } from '../shared/events';
import { hm, shortDay } from '../shared/format';
import { dict, type Lang } from '../shared/i18n';
import { seriesKey } from '../shared/invitationGroups';
import { invitationIndex } from '../shared/invitationIndex';
import { meetingPage } from '../shared/meetingPages';
import { type CalendarEvent } from '../shared/types';

import { meetingMenuProps } from './meetingMenu';
import { MeetingPager } from './MeetingPager';
import { SeriesCount } from './SeriesConflicts';
import { type usePopup } from './usePopup';

export function InvitationPage<T>({
    items,
    lang,
    children,
}: {
    items: T[];
    lang: Lang;
    children: (item: T) => ReactNode;
}) {
    const [page, setPage] = useState(0);
    const visible = meetingPage(items, page);
    const t = dict(lang);
    return (
        <>
            {visible.items.map(children)}
            {visible.pages > 1 && (
                <MeetingPager {...visible} setPage={setPage} t={t} label={t.invitations} />
            )}
        </>
    );
}

export function InvitationGroup<T>({
    first,
    index,
    now,
    items,
    lang,
    children,
}: {
    first: CalendarEvent;
    index: ReturnType<typeof invitationIndex>;
    now: Date;
    items: T[];
    lang: Lang;
    children: (item: T) => ReactNode;
}) {
    const [open, setOpen] = useState(false);
    if (items.length < 2) return children(items[0]);
    const summary = index.summary(first, now);
    return (
        <details className='invitation-series' onToggle={(e) => setOpen(e.currentTarget.open)}>
            <summary>
                <strong>
                    {lang === 'ru' ? 'Серия' : 'Series'} ×{items.length}
                </strong>
                {' · '}
                {displayTitle(first)}
                {first.accountLabel && <span className='hint'> · {first.accountLabel}</span>}
                {summary && (
                    <>
                        <br />
                        <SeriesCount lang={lang} {...summary} />
                    </>
                )}
            </summary>
            {open && (
                <InvitationPage items={items} lang={lang}>
                    {children}
                </InvitationPage>
            )}
        </details>
    );
}

export function PopupInvitations({
    invites,
    events,
    now,
    lang,
    setOpen,
}: Pick<ReturnType<typeof usePopup>['popupSchedule'], 'invites' | 'lang' | 'now' | 'setOpen'> & {
    events: CalendarEvent[];
}) {
    const index = useMemo(() => invitationIndex(events), [events]);
    const t = dict(lang);
    return (
        <InvitationPage items={invites} lang={lang}>
            {(group) => (
                <InvitationGroup
                    key={seriesKey(group[0]) ?? group[0].id}
                    first={group[0]}
                    index={index}
                    now={now}
                    items={group}
                    lang={lang}
                >
                    {(e) => (
                        <button
                            type='button'
                            key={e.id}
                            className='invite-item'
                            onClick={() => setOpen(e)}
                            {...meetingMenuProps(e.id)}
                        >
                            <span className='when tnum nowrap'>
                                {shortDay(e.start, lang)}, {hm(e.start, lang)}
                            </span>
                            <span className='grow nowrap'>{displayTitle(e)}</span>
                            {index.overlaps(e) && <span className='tag-warn'>{t.conflictTag}</span>}
                        </button>
                    )}
                </InvitationGroup>
            )}
        </InvitationPage>
    );
}
