import { type ReactNode, useMemo, useState } from 'react';

import { displayTitle } from '../shared/events';
import { hm, shortDay } from '../shared/format';
import { dict, type Lang } from '../shared/i18n';
import { seriesKey } from '../shared/invitation-groups';
import { invitationIndex } from '../shared/invitation-index';
import { meetingPage } from '../shared/meeting-pages';
import { type CalendarEvent } from '../shared/types';

import { meetingMenuProps } from './meeting-menu';
import { MeetingPager } from './meeting-pager';
import { SeriesCount } from './series-conflicts';
import { type usePopup } from './use-popup';

type Page<T> = ReturnType<typeof meetingPage<T>>;

function InvitationPage<T>({
    visible,
    setPage,
    lang,
    children,
}: {
    visible: Page<T>;
    setPage: (page: number) => void;
    lang: Lang;
    children: (item: T) => ReactNode;
}) {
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
    navigation,
    index,
    now,
    items,
    lang,
    children,
}: {
    navigation?: { visible: Page<T> | null; setPage: (page: number | null) => void };
    first: CalendarEvent;
    index: ReturnType<typeof invitationIndex>;
    now: Date;
    items: T[];
    lang: Lang;
    children: (item: T) => ReactNode;
}) {
    const [localPage, setLocalPage] = useState<number | null>(null);
    if (items.length < 2) return children(items[0]);
    const { visible, setPage } = navigation ?? {
        visible: localPage === null ? null : meetingPage(items, localPage),
        setPage: setLocalPage,
    };
    const summary = index.summary(first, now);
    return (
        <details
            className='invitation-series'
            open={!!visible}
            onToggle={(e) => {
                if (e.currentTarget.open !== !!visible) setPage(e.currentTarget.open ? 0 : null);
            }}
        >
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
            {visible && (
                <InvitationPage visible={visible} setPage={setPage} lang={lang}>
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
    const [page, setPage] = useState(0);
    const index = useMemo(() => invitationIndex(events), [events]);
    const t = dict(lang);
    return (
        <InvitationPage visible={meetingPage(invites, page)} setPage={setPage} lang={lang}>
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
