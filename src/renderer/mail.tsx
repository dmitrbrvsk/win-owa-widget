import { useState } from 'react';

import {
    isInFolder,
    isOwnLetter,
    type MailEdit,
    type MailMessage,
    type MailReplyKind,
} from '../shared/mail';
import { mailAvailable, type MailPrefill } from '../shared/mail-target';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { useI18n } from './hooks';
import { MailComposer } from './mail-composer';
import { MailFolders } from './mail-folders';
import { type Compose } from './mail-letter';
import { MailList } from './mail-list';
import { MailNotices } from './mail-notices';
import { applyToThread, listedRow, newestMessage, rowEdit, trashFor } from './mail-rows';
import { Thread } from './mail-thread';
import { MailToolbar } from './mail-toolbar';
import { useMailActions } from './use-mail-actions';
import { useMailFolders } from './use-mail-folders';
import { useMailKeys } from './use-mail-keys';
import { useMailList } from './use-mail-list';
import { useMailNews } from './use-mail-news';
import { useMailScope } from './use-mail-scope';
import { useMailTarget } from './use-mail-target';
import { retryStale, useMailThread, useReadOnOpen } from './use-mail-thread';
import { useRowSteps } from './use-row-steps';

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

    const where = useMailScope();
    const { folder, query, scope, everywhere } = where;
    const [selected, select] = useState('');
    const [pinned, pin] = useState('');
    const [notice, setNotice] = useState('');
    const [compose, setCompose] = useState<Compose>();
    const [counted, recount] = useState(0);
    const list = useMailList(account, scope, query, where.filter);
    const { folders, error } = useMailFolders(account, list.rev, counted);
    // A letter opened from outside may lie beyond the loaded rows of the inbox.
    const listed = listedRow(list.rows, selected, pinned);
    const opened = useMailThread(account, listed, list);
    const view = folders.find((f) => f.id === scope) ?? { id: scope, name: '', unread: 0 };
    const inView = (message: MailMessage) =>
        everywhere || list.classic || isInFolder(message, view);
    const messages = opened.thread?.messages ?? [];
    const conversation = everywhere || list.classic ? [] : messages.filter(inView);

    const openRow = (id: string) => {
        select(id);
        setNotice('');
    };
    const steps = useRowSteps(list.rows, selected, openRow);

    function show(ids: string[], edit: MailEdit) {
        const row = rowEdit(applyToThread(messages, ids, edit).filter(inView), edit);
        if (row?.action === 'move') {
            steps.leaving();
            pin('');
        }
        if (row) list.patch(listed, row);
        opened.patch(ids, edit);
        recount((value) => value + 1);
    }
    useMailNews(snap.selectedAccountId, () => {
        // The open conversation stays readable even if new mail pushes it off the loaded rows.
        pin(listed);
        recount((value) => value + 1);
        return list.refresh();
    });
    const keepUnread = useReadOnOpen(account, opened, mailMarkRead, (ids) =>
        show(ids, { action: 'read' }),
    );
    const clearSelection = () => {
        select('');
        setNotice('');
    };
    const reset = () => {
        clearSelection();
        list.reload();
    };
    const startNew = (prefill?: MailPrefill) => {
        setNotice('');
        setCompose({ kind: 'new', prefill });
    };
    const revive = async () => {
        // Listing again may no longer have the open conversation, a filtered list above all.
        pin(listed);
        await list.refresh();
        await opened.read();
    };
    const actions = useMailActions(account, {
        en,
        folders,
        revive,
        onChanged: (change) => {
            if (change) show(change.ids, change.edit);
            else reset();
        },
    });
    const locked = !!compose || actions.pending;
    const change = (ids: string[], edit: MailEdit) => {
        keepUnread();
        return actions.change(ids, edit);
    };
    const answered = newestMessage(messages.filter((message) => !message.isDraft));
    const sent = folders.find((f) => f.id === 'sentitems');
    const respond = (kind: MailReplyKind, source: MailMessage) =>
        setCompose({ kind, source, own: isOwnLetter(source, sent) });
    const answer = (kind: MailReplyKind) =>
        answered && (kind === 'reply' || !list.classic) ? () => respond(kind, answered) : undefined;
    const deletable = list.classic ? messages : conversation;
    const trash = trashFor(folders, deletable);
    useMailKeys(
        locked
            ? {}
            : {
                  next: steps.step(1),
                  previous: steps.step(-1),
                  reply: answer('reply'),
                  replyAll: answer('reply_all'),
                  forward: answer('forward'),
                  compose: () => startNew(),
                  delete: trash
                      ? () => {
                            void change(
                                deletable.map((message) => message.id),
                                { action: 'move', folder: trash.id },
                            );
                        }
                      : undefined,
              },
    );
    const startOver = () => {
        actions.dismiss();
        clearSelection();
    };
    const showFolder = (id: string) => {
        where.showFolder(id);
        startOver();
    };
    const held = useMailTarget(account, snap.selectedAccountId, !!compose, en, (target) => {
        const { conversation: id, compose: prefill } = target;
        if (prefill) {
            startNew(prefill);
        } else if (id) {
            showFolder('inbox');
            pin(id);
            openRow(id);
        }
    });
    return (
        <main className='mail-view'>
            <MailToolbar
                snap={snap}
                en={en}
                composing={locked}
                loading={list.loading}
                folder={folder}
                visit={where.visit}
                all={where.all}
                filter={where.filter}
                searching={where.searching}
                onFilter={(value) => {
                    where.setFilter(value);
                    startOver();
                }}
                onQuery={(text, inAll) => {
                    where.search(text, inAll);
                    startOver();
                }}
                onRefresh={() => {
                    actions.dismiss();
                    reset();
                }}
                onNew={() => startNew()}
            />
            <MailNotices
                demo={snap.demo}
                en={en}
                notice={actions.notice || notice || held}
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
                    onSelect={showFolder}
                />
                <MailList
                    en={en}
                    searching={where.searching || where.filter !== 'all'}
                    rows={list.rows}
                    loading={list.loading}
                    error={list.error}
                    hasMore={list.hasMore}
                    selected={selected}
                    disabled={locked}
                    onSelect={openRow}
                    onMore={list.loadMore}
                />
                <section
                    // A new conversation starts at the top; a typed draft outlives the list.
                    key={compose ? 'compose' : opened.key}
                    className='mail-reader'
                    aria-label={en ? 'Message' : 'Письмо'}
                >
                    {compose ? (
                        <MailComposer
                            snap={snap}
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
                                change,
                                fresh: (run) => retryStale(run, revive),
                            }}
                            classic={list.classic}
                            onReply={respond}
                            onRetry={opened.retry}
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
    if (!mailAvailable(snap.settings))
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
