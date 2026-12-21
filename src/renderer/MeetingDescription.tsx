import * as React from 'react';

import { isHttpLink, safeUrl, splitByLinks, urlHost } from '../shared/meetingUrl';
import { type ResponseType } from '../shared/types';

import { api } from './api';
import { type useEventDetail } from './useEventDetail';

const RESP_COLOR: Record<ResponseType, string> = {
    accepted: 'var(--ok)',
    tentative: 'var(--warn)',
    declined: 'var(--danger)',
    organizer: 'var(--accent)',
    notResponded: 'var(--fg3)',
};

const initials = (name: string) =>
    name
        .split(/[\s@.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase())
        .join('');

/** Turns bare https links in plain text into anchors, without touching anything else. */
export function linkify(text: string, onOpen: (url: string) => void) {
    const parts = splitByLinks(text);
    let offset = 0;
    return parts.map((p) => {
        if (!p) return null;
        const partOffset = offset;
        offset += p.length;
        return isHttpLink(p) ? (
            <a
                key={partOffset}
                href={safeUrl(p) ?? undefined}
                title={urlHost(p)}
                onClick={(ev) => {
                    ev.preventDefault();
                    onOpen(p);
                }}
            >
                {p}
            </a>
        ) : (
            <span key={partOffset}>{p}</span>
        );
    });
}

/**
 * How much of a description becomes clickable. Every link in it is a React node of its own, so a body
 * of `"http://a "` repeated — and a description can be 100 000 characters from whoever sent the
 * invitation — would be tens of thousands of nodes in a 400 px window. The rest is still shown, as
 * plain text: nothing disappears without the person seeing it.
 */
const LINKIFY_LIMIT = 5000;

/** Where to stop linkifying: at the limit, but never inside a word, so no link is cut in half. */
function linkifyCut(text: string): number {
    if (text.length <= LINKIFY_LIMIT) return text.length;
    // A link is at most 2048 characters: looking further only walks a run that holds no link at all.
    const space = text.slice(LINKIFY_LIMIT, LINKIFY_LIMIT + 2048).search(/\s/);
    return space < 0 ? LINKIFY_LIMIT : LINKIFY_LIMIT + space;
}

export function MeetingDescription({
    failed,
    details,
    t,
    required,
    visible,
    COLLAPSE,
    setShowAll,
    showAll,
    optional,
    visibleOptional,
    setShowAllOptional,
    showAllOptional,
    body,
}: ReturnType<typeof useEventDetail>['meetingDescription']) {
    const bodyCut = React.useMemo(() => linkifyCut(body), [body]);
    return (
        <>
            {failed && <div className='sec'>—</div>}
            {!details && !failed && <div className='sec'>{t.loading}</div>}
            {details && required.length > 0 && (
                <React.Fragment>
                    <div className='section-title'>
                        {t.required} · {required.length}
                    </div>
                    {visible.map(({ attendee: a, key }) => (
                        <div className='attendee' key={key}>
                            <span className='avatar'>{initials(a.name)}</span>
                            <span className='grow nowrap' title={a.email}>
                                {a.name}
                            </span>
                            <span
                                className='resp-dot'
                                style={{ background: RESP_COLOR[a.response] }}
                            />
                        </div>
                    ))}
                    {required.length > COLLAPSE && (
                        <button
                            type='button'
                            className='btn compact'
                            onClick={() => setShowAll((v) => !v)}
                        >
                            {showAll ? t.close : t.showAll(required.length)}
                        </button>
                    )}
                </React.Fragment>
            )}
            {details && optional.length > 0 && (
                <React.Fragment>
                    <div className='section-title'>
                        {t.optional} · {optional.length}
                    </div>
                    {visibleOptional.map(({ attendee: a, key }) => (
                        <div className='attendee' key={key}>
                            <span className='avatar'>{initials(a.name)}</span>
                            <span className='grow nowrap' title={a.email}>
                                {a.name}
                            </span>
                            <span
                                className='resp-dot'
                                style={{ background: RESP_COLOR[a.response] }}
                            />
                        </div>
                    ))}
                    {optional.length > COLLAPSE && (
                        <button
                            type='button'
                            className='btn compact'
                            onClick={() => setShowAllOptional((v) => !v)}
                        >
                            {showAllOptional ? t.close : t.showAll(optional.length)}
                        </button>
                    )}
                </React.Fragment>
            )}
            {details && (
                <React.Fragment>
                    <div className='section-title'>{t.agenda}</div>
                    {body ? (
                        <div className='body-text'>
                            {linkify(body.slice(0, bodyCut), (u) => {
                                void api.openUrl(u);
                            })}
                            {body.slice(bodyCut)}
                        </div>
                    ) : (
                        <div className='sec'>{t.noAgenda}</div>
                    )}
                </React.Fragment>
            )}
        </>
    );
}
