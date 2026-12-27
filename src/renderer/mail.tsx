import { useEffect, useState } from 'react';

import { type MailEdit, type MailFolderView, type MailThreadView } from '../shared/mail';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { type Compose, MailComposer } from './mail-composer';
import { MailFolders } from './mail-folders';
import { MailList } from './mail-list';
import { Thread } from './mail-thread';
import { MailToolbar } from './mail-toolbar';
import { CLASSIC_FOLDER, useMailList } from './use-mail-list';

import './mail.css';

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
    const [all, setAll] = useState(false);
    const [selected, select] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [compose, setCompose] = useState<Compose>();
    const [detail, setDetail] = useState<{ key: string; items?: MailThreadView; error?: string }>();
    const [pending, setPending] = useState(false);
    const classic = folder === CLASSIC_FOLDER;
    const scope = all && query ? 'msgfolderroot' : folder;
    const list = useMailList(account, scope, query);
    const detailKey = JSON.stringify([scope, query, list.rev, selected]);
    const thread = detail?.key === detailKey ? detail : undefined;
    const locked = !!compose || pending;
    const listed = list.rows.some((row) => row.id === selected) ? selected : '';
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
    }, [account, list.rev]);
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
    const clearSelection = () => {
        select('');
        setDetail(undefined);
        setError('');
        setNotice('');
    };
    const reset = () => {
        clearSelection();
        list.reload();
    };
    async function change(id: string, edit: MailEdit) {
        if (locked) return;
        setPending(true);
        setError('');
        setNotice('');
        try {
            const result = await api.mailChange(
                account,
                [id],
                edit.action,
                edit.action === 'move' ? edit.folder : undefined,
            );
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
                // Keep the current search. Reload the selected message only after the list.
                list.reload();
            }
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setPending(false);
        }
    }
    return (
        <main className='mail-view'>
            <MailToolbar
                snap={snap}
                en={en}
                composing={locked}
                loading={list.loading}
                folder={folder}
                all={all}
                onQuery={(text, everywhere) => {
                    setAll(everywhere);
                    setQuery(text);
                    clearSelection();
                }}
                onRefresh={reset}
                onNew={() => {
                    setNotice('');
                    setCompose({ kind: 'new' });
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
                <MailFolders
                    folders={folders}
                    current={folder}
                    locked={locked}
                    en={en}
                    onSelect={(id) => {
                        setAll(false);
                        setFolder(id);
                        setQuery('');
                        clearSelection();
                    }}
                />
                <MailList
                    en={en}
                    searching={!!query}
                    rows={list.rows}
                    loading={list.loading}
                    error={list.error}
                    hasMore={list.hasMore}
                    selected={selected}
                    disabled={locked}
                    onSelect={(id) => {
                        if (id !== selected) setDetail(undefined);
                        select(id);
                        setNotice('');
                        setError('');
                    }}
                    onMore={list.loadMore}
                />
                <section
                    key={detailKey}
                    className='mail-reader'
                    aria-label={en ? 'Message' : 'Письмо'}
                >
                    {compose ? (
                        <MailComposer
                            account={account}
                            en={en}
                            compose={compose}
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
                            classic={classic}
                            onReply={(kind, source) => setCompose({ kind, source })}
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
