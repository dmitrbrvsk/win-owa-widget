import { Fragment, useCallback, useEffect, useState } from 'react';

import { type AutoReply, replyPeriod } from '../shared/auto-reply';

import { api } from './api';
import { ipcMessage } from './hooks';
import { ScheduleDialog } from './schedule-dialog';

const labels: Record<AutoReply['state'], [string, string]> = {
    off: ['Автоответ', 'Auto-reply'],
    on: ['Автоответ включён', 'Auto-reply is on'],
    scheduled: ['Автоответ по расписанию', 'Auto-reply scheduled'],
};

/** Tells at a glance whether the mailbox answers by itself, and turns that off. */
export function AutoReplyButton({ account, en }: { account: string; en: boolean }) {
    const [reply, setReply] = useState<AutoReply>();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const read = useCallback(
        () =>
            api.mailAutoReply(account).then(
                (value) => {
                    setReply(value);
                    setError('');
                },
                (e: unknown) => setError(ipcMessage(e)),
            ),
        [account],
    );
    useEffect(() => {
        void read();
    }, [read]);
    async function turnOff() {
        setBusy(true);
        try {
            if (await api.mailAutoReplyOff(account)) await read();
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    const state = reply?.state ?? 'off';
    return (
        <Fragment>
            <button
                type='button'
                className={`btn${state === 'off' ? '' : ' mail-auto-reply-on'}`}
                onClick={() => {
                    setOpen(true);
                    void read();
                }}
            >
                {labels[state][en ? 1 : 0]}
            </button>
            {open && (
                <ScheduleDialog
                    title={en ? 'Automatic replies' : 'Автоответ'}
                    close={() => setOpen(false)}
                >
                    {error && (
                        <p className='msg bad' role='alert'>
                            {error}
                        </p>
                    )}
                    {reply ? (
                        <ReplyState
                            reply={reply}
                            en={en}
                            busy={busy}
                            onTurnOff={() => {
                                void turnOff();
                            }}
                        />
                    ) : (
                        !error && <p className='hint'>{en ? 'Checking…' : 'Проверяю…'}</p>
                    )}
                </ScheduleDialog>
            )}
        </Fragment>
    );
}

function ReplyState({
    reply,
    en,
    busy,
    onTurnOff,
}: {
    reply: AutoReply;
    en: boolean;
    busy: boolean;
    onTurnOff: () => void;
}) {
    if (reply.state === 'off')
        return (
            <p>
                {en
                    ? 'Automatic replies are off. Turn them on in the calendar: Vacation planner.'
                    : 'Автоответ выключен. Включить его можно в календаре: «Подготовка к отпуску».'}
            </p>
        );
    const period = replyPeriod(reply, en);
    return (
        <Fragment>
            <p>
                {labels[reply.state][en ? 1 : 0]}
                {period && `: ${period}`}
            </p>
            {reply.external && (
                <p className='hint'>
                    {en
                        ? 'People outside the organisation are answered too.'
                        : 'Отвечает и людям вне организации.'}
                </p>
            )}
            <p className='mail-auto-reply-text'>{reply.message}</p>
            <button type='button' className='btn primary' disabled={busy} onClick={onTurnOff}>
                {en ? 'Turn off' : 'Выключить'}
            </button>
        </Fragment>
    );
}
