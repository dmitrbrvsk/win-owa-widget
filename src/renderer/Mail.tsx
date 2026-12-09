import { useEffect, useState } from 'react';

import { type MailMessage, type MailPage } from '../shared/mail';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { MailComposer } from './MailComposer';
import { MailList } from './MailList';
import { MailReader } from './MailReader';
import { MailToolbar } from './MailToolbar';

import './mail.css';

function Mailbox({ snap, en }: { snap: Snapshot; en: boolean }) {
    const { account } = snap.participantGroups;
    const [list, setList] = useState<{ key: string; page?: MailPage; error?: string }>();
    const [history, setHistory] = useState([0]);
    const [reload, setReload] = useState(0);
    const [selected, setSelected] = useState('');
    const [detail, setDetail] = useState<{ id: string; message?: MailMessage; error?: string }>();
    const [notice, setNotice] = useState('');
    const [compose, setCompose] = useState<{ reply: MailMessage | null } | null>(null);
    const offset = history.at(-1)!;
    const listKey = `${account}|${offset}|${reload}`;
    const currentList = list?.key === listKey ? list : undefined;
    const currentDetail = detail?.id === selected ? detail : undefined;
    const page = currentList?.page ?? null;
    const error = currentList?.error ?? '';
    const message = currentDetail?.message ?? null;
    const detailError = currentDetail?.error ?? '';
    useEffect(() => {
        let alive = true;
        void api
            .mailInbox(account, offset)
            .then((value) => {
                if (alive) setList({ key: listKey, page: value });
            })
            .catch((e) => {
                if (alive) setList({ key: listKey, error: ipcMessage(e) });
            });
        return () => {
            alive = false;
        };
    }, [account, offset, listKey]);
    useEffect(() => {
        let alive = true;
        if (selected)
            void api
                .mailMessage(account, selected)
                .then((value) => {
                    if (alive) setDetail({ id: selected, message: value });
                })
                .catch((e) => {
                    if (alive) setDetail({ id: selected, error: ipcMessage(e) });
                });
        return () => {
            alive = false;
        };
    }, [account, selected]);
    const refresh = () => {
        setSelected('');
        setHistory([0]);
        setReload((n) => n + 1);
    };
    const navigate = (next: number[]) => {
        setSelected('');
        setHistory(next);
    };
    return (
        <main className='mail-view'>
            <MailToolbar
                snap={snap}
                en={en}
                composing={!!compose}
                loading={!page && !error}
                onRefresh={refresh}
                onNew={() => {
                    setNotice('');
                    setCompose({ reply: null });
                }}
            />
            {snap.demo && (
                <p className='msg'>
                    {en
                        ? 'Demo: fictional messages. Nothing is sent.'
                        : 'Демо: все письма вымышлены. Отправка ничего не рассылает.'}
                </p>
            )}
            {notice && (
                <p className='msg ok' role='status'>
                    {notice}
                </p>
            )}
            <div className='mail-columns'>
                <MailList
                    page={page}
                    error={error}
                    selected={selected}
                    disabled={!!compose}
                    en={en}
                    canBack={history.length > 1}
                    onSelect={setSelected}
                    onPrevious={() => navigate(history.slice(0, -1))}
                    onNext={() => {
                        if (page?.nextOffset) navigate([...history, page.nextOffset]);
                    }}
                />
                <section className='mail-reader' aria-label={en ? 'Message' : 'Письмо'}>
                    {compose ? (
                        <MailComposer
                            account={account}
                            reply={compose.reply}
                            en={en}
                            onClose={() => setCompose(null)}
                            onSent={() => {
                                setCompose(null);
                                setNotice(
                                    en
                                        ? 'Sent. A copy is saved in Sent Items.'
                                        : 'Письмо отправлено. Копия сохранена в «Отправленных».',
                                );
                            }}
                        />
                    ) : (
                        <MailReader
                            message={message}
                            error={detailError}
                            selected={selected}
                            en={en}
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
