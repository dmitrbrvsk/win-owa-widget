// The unread mail card of the popup: the number at once, the letters when it is opened.
import { useEffect, useState } from 'react';

import { hm, shortDay } from '../shared/format';
import { type Lang } from '../shared/i18n';
import { type MailUnreadItem } from '../shared/mail';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';

export function PopupMail({
    snap,
    lang,
    onError,
}: {
    snap: Snapshot;
    lang: Lang;
    onError: (message: string) => void;
}) {
    const { mailEnabled, mailTray, privacyMode } = snap.settings;
    if (!mailEnabled || !mailTray || privacyMode || !snap.mailUnread) return null;
    const accounts = snap.accounts?.filter((account) => account.visible).map(({ id }) => id);
    return (
        <UnreadCard
            count={snap.mailUnread}
            shownAccounts={accounts?.join(',') ?? ''}
            lang={lang}
            onError={onError}
        />
    );
}

function useUnreadLetters(open: boolean, count: number, shownAccounts: string) {
    const [letters, setLetters] = useState<MailUnreadItem[]>([]);
    const [news, setNews] = useState(0);
    useEffect(() => api.onMailChanged(() => setNews((value) => value + 1)), []);
    useEffect(() => {
        if (!open) return;
        let alive = true;
        const show = (found: MailUnreadItem[]) => {
            if (alive) setLetters(found);
        };
        void api
            .mailUnread()
            .then(show)
            .catch(() => show([]));
        return () => {
            alive = false;
        };
    }, [open, count, shownAccounts, news]);
    return letters;
}

function UnreadCard({
    count,
    shownAccounts,
    lang,
    onError,
}: {
    count: number;
    shownAccounts: string;
    lang: Lang;
    onError: (message: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const letters = useUnreadLetters(open, count, shownAccounts);
    const title = lang === 'en' ? 'Mail' : 'Почта';
    return (
        <div className='invites popup-mail'>
            <button
                type='button'
                className='invites-head'
                aria-label={`${title} ${count}`}
                onClick={() => setOpen((value) => !value)}
                aria-expanded={open}
            >
                <Icon name='inbox' size={16} color='var(--accent)' />
                <span className='grow'>{title}</span>
                <span className='count tnum'>{count}</span>
                <Icon name={open ? 'chevU' : 'chevD'} size={14} />
            </button>
            {open &&
                letters.map((letter) => (
                    <button
                        type='button'
                        key={`${letter.accountId ?? ''}|${letter.id}`}
                        className='invite-item popup-mail-row'
                        onClick={() => {
                            const target = {
                                accountId: letter.accountId,
                                conversation: letter.id,
                            };
                            void api.openMail(target).catch((e) => onError(ipcMessage(e)));
                        }}
                    >
                        <span className='ellipsis'>
                            {letter.from.name || letter.from.address}
                            {letter.accountLabel && ` · ${letter.accountLabel}`}
                        </span>
                        <span className='when ellipsis'>
                            {shortDay(letter.received, lang)}, {hm(letter.received, lang)} ·{' '}
                            {letter.subject || (lang === 'en' ? '(No subject)' : '(Без темы)')}
                        </span>
                    </button>
                ))}
        </div>
    );
}
