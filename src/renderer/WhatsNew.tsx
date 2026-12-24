import { useEffect, useState } from 'react';

import { type Lang } from '../shared/i18n';
import { type Snapshot } from '../shared/types';
import { type NewsBlock, type NewsEntry } from '../shared/whatsNew';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { Icon } from './icons';
import { ScheduleDialog } from './ScheduleDialog';

declare const NEWS_CATALOG: NewsEntry[];
const releases = typeof NEWS_CATALOG === 'undefined' ? [] : NEWS_CATALOG;

const copy = {
    ru: {
        title: 'Что нового',
        history: 'История обновлений',
        all: 'Все изменения',
        done: 'Понятно',
        auto: 'Показывать новинки после обновления',
        hint: 'Краткая сводка в виджете. История доступна и при отключенном показе.',
    },
    en: {
        title: 'What’s new',
        history: 'Update history',
        all: 'All changes',
        done: 'Got it',
        auto: 'Show what’s new after updates',
        hint: 'Show a brief summary in the widget. History stays available when this is off.',
    },
};

function Changes({ blocks }: { blocks: NewsBlock[] }) {
    const groups: NewsBlock[][] = [];
    for (const block of blocks) {
        const last = groups.at(-1);
        if (block.kind === 'item' && last?.[0].kind === 'item') last.push(block);
        else groups.push([block]);
    }
    return groups.map((group) => {
        const [first] = group;
        const key = first.text;
        if (first.kind === 'heading') return <h3 key={key}>{first.text}</h3>;
        if (first.kind === 'paragraph') return <p key={key}>{first.text}</p>;
        return (
            <ul key={key}>
                {group.map((item) => (
                    <li key={item.text}>{item.text}</li>
                ))}
            </ul>
        );
    });
}

function HistoryButton({ lang, currentOnly = false }: { lang: Lang; currentOnly?: boolean }) {
    const [opened, setOpened] = useState(false);
    const t = copy[lang];
    // A cached tray window survives blur. A new navigation must not leave the modal on top.
    useEffect(() => {
        if (!opened || !currentOnly) return;
        const close = () => setOpened(false);
        const unsubscribe = [
            api.onPopupShown(close),
            api.onOpenEvent(close),
            api.onPaletteRequested(close),
        ];
        return () => {
            for (const remove of unsubscribe) remove();
        };
    }, [currentOnly, opened]);
    const title = currentOnly ? t.title : t.history;
    return (
        <div>
            <button
                type='button'
                className='btn compact'
                aria-haspopup='dialog'
                onClick={() => setOpened(true)}
            >
                {currentOnly ? t.all : t.history}
            </button>
            {opened && (
                <ScheduleDialog title={title} close={() => setOpened(false)}>
                    <div className='news-history'>
                        {(currentOnly ? releases.slice(0, 1) : releases).map((release, index) => (
                            <details key={release.version} open={index === 0}>
                                <summary>OWA Widget {release.version}</summary>
                                <Changes blocks={release[lang].changes} />
                            </details>
                        ))}
                    </div>
                </ScheduleDialog>
            )}
        </div>
    );
}

export function currentNews(snap: Snapshot) {
    const state = snap.whatsNew;
    const latest = releases[0];
    return state?.enabled &&
        state.pending &&
        state.latest === snap.version &&
        latest?.version === snap.version
        ? latest
        : undefined;
}

export function NewsCard({ snap, latest }: { snap: Snapshot; latest: NewsEntry }) {
    const { lang } = useI18n(snap);
    const [error, setError] = useState('');
    const [expanded, setExpanded] = useState(true);
    const t = copy[lang];
    return (
        <section className='productivity-card news-card' aria-label={t.title}>
            <button
                type='button'
                className='news-heading'
                aria-expanded={expanded}
                onClick={() => {
                    setError('');
                    setExpanded(!expanded);
                }}
            >
                <strong>{t.title}</strong>
                <span title={latest.version} className='nowrap'>
                    {latest.version}
                </span>
                <Icon name={expanded ? 'chevU' : 'chevD'} size={14} />
            </button>
            {expanded && (
                <ul className='news-highlights scroll'>
                    {latest[lang].highlights.map((item) => (
                        <li key={item}>{item}</li>
                    ))}
                </ul>
            )}
            <div className='news-actions'>
                <HistoryButton lang={lang} currentOnly={true} />
                <button
                    type='button'
                    className='btn primary compact'
                    onClick={() => {
                        void api.dismissWhatsNew(snap.version).catch((e) => {
                            setExpanded(false);
                            setError(ipcMessage(e));
                        });
                    }}
                >
                    {t.done}
                </button>
            </div>
            {error && (
                <div className='msg bad' role='alert'>
                    {error}
                </div>
            )}
        </section>
    );
}

export function NewsSettings({ snap }: { snap: Snapshot }) {
    const { lang } = useI18n(snap);
    const t = copy[lang];
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const enabled = snap.whatsNew?.enabled ?? true;
    return (
        <div className='card news-settings'>
            <div className='setting-row'>
                <div className='label'>
                    <div>{t.auto}</div>
                    <div className='hint'>{t.hint}</div>
                </div>
                <button
                    type='button'
                    className='switch'
                    role='switch'
                    aria-checked={enabled}
                    aria-label={t.auto}
                    disabled={saving}
                    onClick={() => {
                        setSaving(true);
                        setError('');
                        void api
                            .setWhatsNew(!enabled)
                            .catch((e) => setError(ipcMessage(e)))
                            .finally(() => setSaving(false));
                    }}
                />
            </div>
            <div className='setting-row'>
                <div className='label'>
                    {t.title} · {snap.version}
                </div>
                <HistoryButton lang={lang} />
            </div>
            {error && (
                <div className='setting-row msg bad' role='alert'>
                    {error}
                </div>
            )}
        </div>
    );
}
