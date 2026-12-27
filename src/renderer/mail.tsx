import { useEffect, useState } from 'react';

import { isInFolder, type MailEdit, type MailFolderView, type MailMessage } from '../shared/mail';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { type Compose, MailComposer } from './mail-composer';
import { MailFolders } from './mail-folders';
import { MailList } from './mail-list';
import { MailNotices } from './mail-notices';
import { applyToThread, rowEdit } from './mail-rows';
import { Thread } from './mail-thread';
import { MailToolbar } from './mail-toolbar';
import { useMailActions } from './use-mail-actions';
import { useMailList } from './use-mail-list';
import { useMailThread, useReadOnOpen } from './use-mail-thread';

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
    const { mailMarkRead } = snap.settings;

    const [folders, setFolders] = useState<MailFolderView[]>([]);
    const [folder, setFolder] = useState('inbox');
    const [query, setQuery] = useState('');
    const [all, setAll] = useState(false);
    const [selected, select] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [compose, setCompose] = useState<Compose>();
    const [counted, recount] = useState(0);
    const everywhere = all && !!query;
    const scope = everywhere ? 'msgfolderroot' : folder;
    const list = useMailList(account, scope, query);
    const listed = list.rows.some((row) => row.id === selected) ? selected : '';
    const opened = useMailThread(account, listed, list);
    const view = folders.find((f) => f.id === scope) ?? { id: scope, name: '', unread: 0 };
    const inView = (message: MailMessage) =>
        everywhere || list.classic || isInFolder(message, view);
    const messages = opened.thread?.messages ?? [];
    const conversation = everywhere || list.classic ? [] : messages.filter(inView);

    function show(ids: string[], edit: MailEdit) {
        const row = rowEdit(applyToThread(messages, ids, edit).filter(inView), edit);
        if (row) list.patch(listed, row);
        opened.patch(ids, edit);
        recount((value) => value + 1);
    }
    const keepUnread = useReadOnOpen(account, opened, mailMarkRead, (ids) =>
        show(ids, { action: 'read' }),
    );
    const clearSelection = () => {
        select('');
        setError('');
        setNotice('');
    };
    const reset = () => {
        clearSelection();
        list.reload();
    };
    const actions = useMailActions(account, {
        en,
        folders,
        revive: async () => {
            await list.refresh();
            await opened.read();
        },
        onChanged: (change) => {
            if (change) show(change.ids, change.edit);
            else reset();
        },
    });
    const locked = !!compose || actions.pending;
    const startOver = () => {
        actions.dismiss();
        clearSelection();
    };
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
    }, [account, list.rev, counted]);

    return (
        <main className='mail-view'>
            <MailToolbar
                snap={snap}
                en={en}
                composing={locked}
                loading={list.loading}
                folder={folder}
                all={all}
                onQuery={(text, inAll) => {
                    setAll(inAll);
                    setQuery(text);
                    startOver();
                }}
                onRefresh={() => {
                    actions.dismiss();
                    reset();
                }}
                onNew={() => {
                    setNotice('');
                    setCompose({ kind: 'new' });
                }}
            />
            <MailNotices
                demo={snap.demo}
                en={en}
                notice={actions.notice || notice}
                error={actions.error || error}
                undo={actions.canUndo ? actions.undo : undefined}
                busy={locked}
            />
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
                        startOver();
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
                        select(id);
                        setNotice('');
                        setError('');
                    }}
                    onMore={list.loadMore}
                />
                <section
                    key={opened.key}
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
                                actions.dismiss();
                                reset();
                                setNotice(sentNotice(snap.demo, en));
                            }}
                        />
                    ) : (
                        <Thread
                            account={account}
                            en={en}
                            selected={listed}
                            thread={opened.thread}
                            error={opened.error}
                            conversation={conversation}
                            markRead={mailMarkRead}
                            controls={{
                                folders,
                                pending: actions.pending,
                                change: (ids, edit) => {
                                    keepUnread();
                                    return actions.change(ids, edit);
                                },
                            }}
                            classic={list.classic}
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
