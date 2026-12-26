import * as React from 'react';

import { type AgendaNode } from '../shared/agenda';
import { isHttpLink, safeUrl, splitByLinks, urlHost } from '../shared/meeting-url';
import { type ResponseType } from '../shared/types';

import { api } from './api';
import { type useEventDetail } from './use-event-detail';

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
function linkifyCut(text: string, limit = LINKIFY_LIMIT): number {
    if (text.length <= limit) return text.length;
    // A link is at most 2048 characters: looking further only walks a run that holds no link at all.
    const space = text.slice(limit, limit + 2048).search(/\s/);
    return space < 0 ? limit : limit + space;
}

function renderAgenda(
    nodes: AgendaNode[],
    prefix: string,
    budget: { left: number },
): React.ReactNode {
    return nodes.map((node, index) => {
        const key = `${prefix}-${index}`;
        if (typeof node === 'string') {
            if (budget.left <= 0) return node;
            const cut = linkifyCut(node, budget.left);
            budget.left -= node.length;
            return (
                <React.Fragment key={key}>
                    {linkify(node.slice(0, cut), (url) => {
                        void api.openUrl(url);
                    })}
                    {node.slice(cut)}
                </React.Fragment>
            );
        }
        return React.createElement(
            node.tag,
            { key },
            node.tag === 'br' ? undefined : renderAgenda(node.children, key, budget),
        );
    });
}

export function MeetingDescription({
    previousText,
    lang,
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
            {failed && (
                <div role='status' className='sec'>
                    {previousText ? (
                        <>
                            <p>
                                {lang === 'ru'
                                    ? 'Не удалось обновить встречу. Показано предыдущее описание.'
                                    : 'Could not refresh the meeting. Showing the previous description.'}
                            </p>
                            <div className='body-text'>{previousText}</div>
                        </>
                    ) : lang === 'ru' ? (
                        'Не удалось загрузить данные встречи'
                    ) : (
                        'Could not load meeting details'
                    )}
                </div>
            )}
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
                    {details.agenda ? (
                        <div className='agenda-view body-text'>
                            {renderAgenda(details.agenda, 'a', { left: LINKIFY_LIMIT })}
                        </div>
                    ) : body ? (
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
