import { relevantTimed } from '../shared/events';
import { type Lang } from '../shared/i18n';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { useI18n, useNow } from './hooks';

const tr = (lang: Lang, ru: string, en: string) => (lang === 'ru' ? ru : en);

export function MiniWidget({ snap }: { snap: Snapshot }) {
    const { lang } = useI18n(snap);
    const now = useNow(1000);
    const next = relevantTimed(snap.events)
        .filter((e) => Date.parse(e.start) >= now.getTime())
        .toSorted((a, b) => a.start.localeCompare(b.start))[0];
    const seconds = next
        ? Math.max(0, Math.ceil((Date.parse(next.start) - now.getTime()) / 1000))
        : 0;
    const hideTitle =
        snap.settings.privacyMode || snap.extraPreferences?.profile === 'presentation';
    return (
        <div className='mini-widget'>
            <div className='mini-drag'>
                {tr(lang, 'Следующая встреча', 'Next meeting')}{' '}
                <button
                    type='button'
                    className='icon-btn'
                    aria-label={tr(lang, 'Закрыть', 'Close')}
                    onClick={() => {
                        void api.hideMini().catch(() => api.closeWindow());
                    }}
                >
                    ×
                </button>
            </div>
            <button
                type='button'
                className='mini-open'
                onClick={() => {
                    void api.openCalendar();
                }}
            >
                <strong>
                    {next
                        ? [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
                              .map((n) => String(n).padStart(2, '0'))
                              .join(':')
                        : '—'}
                </strong>
                <span className='nowrap'>
                    {next
                        ? hideTitle
                            ? tr(lang, 'Встреча', 'Meeting')
                            : next.title
                        : tr(lang, 'Нет предстоящих встреч', 'No upcoming meetings')}
                </span>
            </button>
        </div>
    );
}
