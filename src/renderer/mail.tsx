import { useEffect, useState } from 'react';

import {
    type MailEdit,
    type MailFolderView,
    type MailMessage,
    type MailPage,
    type MailThreadView,
} from '../shared/mail';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { MailComposer } from './mail-composer';
import { MailFilters } from './mail-filters';
import { MailList } from './mail-list';
import { Thread } from './mail-thread';
import { MailToolbar } from './mail-toolbar';

import './mail.css';

function nextPage(page?: MailPage) {
    return page?.cursor ?? page?.nextOffset;
}
function selectedMessage(page: MailPage | undefined, id: string) {
    return page?.messages.some((m) => m.id === id) ? id : '';
}
function folderChoices(folders: MailFolderView[], en: boolean) {
    return folders.some((f) => f.id === 'inbox')
        ? folders
        : [{ id: 'inbox', name: en ? 'Inbox' : 'Входящие', unread: 0 }, ...folders];
}
function sentNotice(demo: boolean, en: boolean) {
    if (demo)
        return en
            ? 'Demo complete. No email sent.'
            : 'Демонстрация завершена. Письмо не отправлено.';
    return en
        ? 'Sent. A copy is saved in Sent Items.'
        : 'Письмо отправлено. Копия сохранена в «Отправленных».';
}
function Mailbox({ snap, en }: { snap: Snapshot; en: boolean }) {
    const { account } = snap.participantGroups;

    const [folders, setFolders] = useState<MailFolderView[]>([]);
    const [folder, setFolder] = useState('inbox');
    const [query, setQuery] = useState('');
    const [history, setHistory] = useState<string[]>([]);
    const [rev, refresh] = useState(0);
    const [selected, select] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [compose, setCompose] = useState<{ reply: MailMessage | null }>();
    const [all, setAll] = useState(false);
    const [list, setList] = useState<{ key: string; page?: MailPage; error?: string }>();
    const [detail, setDetail] = useState<{ key: string; items?: MailThreadView; error?: string }>();
    const cursor = history.at(-1);
    const classic = folder === ':ews';
    const scope = all && query ? 'msgfolderroot' : folder;
    const key = JSON.stringify([scope, cursor, query, rev]);
    const current = list?.key === key ? list : undefined;
    const detailKey = JSON.stringify([key, selected]);
    const thread = detail?.key === detailKey ? detail : undefined;
    const [pending, setPending] = useState(false);
    const locked = !!compose || pending;
    const listed = selectedMessage(current?.page, selected);
    useEffect(() => {
        let alive = true;
        const load = async () => {
            if (!alive) return;
            try {
                const result = classic
                    ? await api.mailInbox(account, Number(cursor ?? 0))
                    : await api.mailList(account, scope, query, cursor);
                if (alive) setList({ key, page: result });
            } catch (e) {
                if (alive) setList({ key, error: ipcMessage(e) });
            }
        };
        void Promise.resolve().then(load);
        return () => {
            alive = false;
        };
    }, [account, key, classic, scope, query, cursor]);
    useEffect(() => {
        let alive = true;
        void Promise.resolve().then(async () => {
            if (!alive) return;
            try {
                const result = await api.mailFolders(account);
                if (alive) setFolders(result);
            } catch (e) {
                if (alive) setError(ipcMessage(e));
            }
        });
        return () => {
            alive = false;
        };
    }, [account, rev]);
    useEffect(() => {
        if (!listed) return;
        let alive = true;
        const load = classic
            ? api.mailMessage(account, selected).then((m) => ({ messages: [m] }))
            : api.mailThread(account, selected);
        void load
            .then((items) => {
                if (alive) setDetail({ key: detailKey, items });
            })
            .catch((e) => {
                if (alive) setDetail({ key: detailKey, error: ipcMessage(e) });
            });
        return () => {
            alive = false;
        };
    }, [account, detailKey, classic, selected, listed]);
    const navigate = (tokens: string[]) => {
        select('');
        setDetail(undefined);
        setHistory(tokens);
        setError('');
        setNotice('');
    };
    const reset = () => {
        navigate([]);
        refresh((v) => v + 1);
    };
    async function change(id: string, edit: MailEdit) {
        if (locked) return;
        setPending(true);
        setError('');
        setNotice('');
        try {
            const result = await api.mailChange(
                account,
                id,
                edit.action,
                edit.action === 'move' ? edit.folder : undefined,
            );
            if (result.status === 'cancelled') return;
            if (result.status === 'uncertain') {
                reset();
                setError(
                    en
                        ? 'Change not confirmed. Check the message before retrying.'
                        : 'Изменение не подтверждено. Проверьте письмо перед повторной попыткой.',
                );
            } else if (edit.action === 'move') {
                const destination = folders.find((f) => f.id === edit.folder)?.name;
                reset();
                setNotice((en ? 'Message moved to ' : 'Письмо перемещено в ') + destination);
            } else {
                // Keep the current search and page. Reload the selected message only after the list.
                refresh((v) => v + 1);
            }
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setPending(false);
        }
    }
    const next = nextPage(current?.page);
    const choices = folderChoices(folders, en);
    return (
        <main className='mail-view'>
            <MailToolbar
                snap={snap}
                en={en}
                composing={locked}
                loading={!current}
                onRefresh={reset}
                onNew={() => {
                    setNotice('');
                    setCompose({ reply: null });
                }}
            />
            {snap.demo && (
                <p className='mail-demo'>
                    {en
                        ? 'Demo · Fictional mail. Nothing is sent.'
                        : 'Демо · Вымышленные письма. Отправка отключена.'}
                </p>
            )}
            {notice && (
                <p className='msg ok' role='status'>
                    {notice}
                </p>
            )}
            {error && (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            )}
            <div className='mail-columns'>
                <aside className='mail-nav'>
                    <MailFilters
                        key={folder}
                        folder={folder}
                        choices={choices}
                        all={all}
                        locked={locked}
                        en={en}
                        onFolder={(id) => {
                            setAll(false);
                            setFolder(id);
                            setQuery('');
                            navigate([]);
                        }}
                        onQuery={(q, everywhere) => {
                            setAll(everywhere);
                            setQuery(q);
                            navigate([]);
                        }}
                    />
                    <MailList
                        en={en}
                        searching={!!query}
                        page={current?.page ?? null}
                        error={current?.error ?? ''}
                        selected={selected}
                        disabled={locked}
                        canBack={history.length > 0}
                        onSelect={(id) => {
                            if (id !== selected) setDetail(undefined);
                            select(id);
                            setNotice('');
                            setError('');
                        }}
                        onPrevious={() => navigate(history.slice(0, -1))}
                        onNext={() => {
                            if (next !== undefined) navigate([...history, String(next)]);
                        }}
                    />
                </aside>
                <section
                    key={detailKey}
                    className='mail-reader'
                    aria-label={en ? 'Message' : 'Письмо'}
                >
                    {compose ? (
                        <MailComposer
                            account={account}
                            en={en}
                            {...compose}
                            onClose={() => setCompose(undefined)}
                            onSent={() => {
                                setCompose(undefined);
                                reset();
                                setNotice(sentNotice(snap.demo, en));
                            }}
                        />
                    ) : (
                        <Thread
                            account={account}
                            en={en}
                            selected={listed}
                            thread={thread}
                            controls={{ folders, pending, change }}
                            onReply={(reply) => setCompose({ reply })}
                        />
                    )}
                </section>
            </div>
        </main>
    );
}
export function Mail({ snap }: { snap: Snapshot }) {
    const { lang } = useI18n(snap);
    const en = lang === 'en';
    if (!snap.settings.mailEnabled || snap.settings.privacyMode)
        return (
            <main className='mail-view'>
                <h1>{en ? 'Mail is disabled' : 'Почта выключена'}</h1>
                <p>
                    {en
                        ? 'Enable mail in Settings if you need it.'
                        : 'При необходимости включите почту в настройках.'}
                </p>
                <button
                    type='button'
                    className='btn'
                    onClick={() => {
                        void api.openSettings();
                    }}
                >
                    {en ? 'Settings' : 'Настройки'}
                </button>
            </main>
        );
    return (
        <Mailbox
            key={`${snap.selectedAccountId ?? ''}|${snap.participantGroups.account}`}
            snap={snap}
            en={en}
        />
    );
}
