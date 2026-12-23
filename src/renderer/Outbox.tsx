import { useEffect, useRef, useState } from 'react';

import { dateText, localDate } from '../shared/meetingForm';
import { type Delivery, type Letter, type OutboxItem, readRecipients } from '../shared/outbox';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useNow } from './hooks';
import { Icon } from './icons';
import { DeliveryFooter, deliveryMessage } from './OutboxFooter';
import { type Draft, type Kept, KeptLetters, Queue, useOutbox } from './OutboxQueue';

function tomorrow() {
    const day = new Date();
    day.setDate(day.getDate() + 1);
    return `${dateText(day)}T09:00`;
}

const empty: Draft = { to: '', cc: '', subject: '', body: '' };
const filled = (draft: Draft) => Object.values(draft).some(Boolean);

export function OutboxButton({ snap, ru }: { snap: Snapshot; ru: boolean }) {
    const [sender, setSender] = useState<{ id: string; revision?: number }>();
    const select = (id: string) =>
        setSender({
            id,
            revision: snap.accounts?.find((a) => a.id === id)?.ownerRevision,
        });
    const current =
        sender &&
        (snap.demo
            ? sender.id === 'demo'
            : snap.accounts?.some(
                  (a) => a.id === sender.id && a.ownerRevision === sender.revision,
              ));
    const title = ru ? 'Написать письмо и открыть исходящие' : 'Compose and view outbox';
    if (snap.settings.privacyMode) return null;
    return (
        <>
            <button
                type='button'
                className='icon-btn'
                title={title}
                aria-label={title}
                disabled={!snap.demo && !snap.primaryAccountId}
                onClick={() => select(snap.demo ? 'demo' : (snap.primaryAccountId ?? ''))}
            >
                <Icon name='mail' />
            </button>
            {current && (
                <Compose
                    snap={snap}
                    ru={ru}
                    close={() => setSender(undefined)}
                    account={sender.id}
                    setAccount={select}
                />
            )}
        </>
    );
}

function Compose({
    snap,
    ru,
    close,
    account,
    setAccount,
}: {
    snap: Snapshot;
    ru: boolean;
    close: () => void;
    account: string;
    setAccount: (id: string) => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [draft, setDraft] = useState(empty);
    const [kept, setKept] = useState<Kept[]>([]);
    const [scheduled, setScheduled] = useState(false);
    const [when, setWhen] = useState(tomorrow);
    const [undo, setUndo] = useState<Delivery['undo']>(20);
    const [busy, setBusy] = useState(false);
    const { items, setItems, readError } = useOutbox(account, busy);
    const [actionError, setError] = useState('');
    const error = actionError || readError;
    const [message, setMessage] = useState<'' | keyof ReturnType<typeof deliveryMessage>>('');
    const now = useNow(1000);
    useEffect(() => {
        dialog.current?.showModal();
    }, []);
    async function send() {
        setError('');
        setMessage('');
        const to = readRecipients(draft.to);
        const cc = readRecipients(draft.cc);
        const [invalid] = [...to.invalid, ...cc.invalid];
        if (invalid) {
            setError((ru ? 'Проверьте адрес: ' : 'Check the address: ') + invalid.slice(0, 80));
            return;
        }
        setBusy(true);
        try {
            const [date, time] = when.split('T', 2);
            const at = scheduled ? (localDate(date, time)?.getTime() ?? NaN) : undefined;
            const entry = await api.queueLetter(account, {
                ...draft,
                to: to.addresses,
                cc: cc.addresses,
                undo,
                at,
            });
            if (!entry) return;
            setDraft(empty);
            setScheduled(false);
            setItems((old) => [entry, ...old]);
            dialog.current?.scrollTo?.(0, 0);
            setMessage('queued');
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    async function cancel(item: OutboxItem) {
        setBusy(true);
        setError('');
        setMessage('');
        try {
            const letter: Letter = await api.cancelLetter(account, item.id);
            setItems((old) => old.filter((i) => i.id !== item.id));
            const restored = { ...letter, to: letter.to.join(', '), cc: letter.cc.join(', ') };
            if (filled(draft)) setKept((old) => [{ id: item.id, draft: restored }, ...old]);
            else {
                setDraft(restored);
                setScheduled(false);
            }
            setMessage(item.status === 'waiting' ? 'cancelled' : 'removed');
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <dialog
            ref={dialog}
            className='planning-dialog outbox'
            aria-label={ru ? 'Исходящие' : 'Outbox'}
            onCancel={(e) => {
                e.preventDefault();
                if (!busy) close();
            }}
        >
            <div className='row'>
                <h2 className='grow'>
                    {ru ? 'Новое письмо' : 'New email'}
                    {snap.demo ? ' · DEMO' : ''}
                </h2>
                <button type='button' className='btn compact' disabled={busy} onClick={close}>
                    {ru ? 'Закрыть' : 'Close'}
                </button>
            </div>
            {!snap.demo && (
                <label>
                    {ru ? 'От кого' : 'From'}
                    <select
                        className='field wide'
                        disabled={busy}
                        value={account}
                        onChange={(e) => {
                            setAccount(e.target.value);
                            setItems([]);
                            setError('');
                            setMessage('');
                        }}
                    >
                        {snap.accounts?.map((a) => (
                            <option key={a.id} value={a.id}>
                                {a.label}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            <Queue items={items} busy={busy} ru={ru} cancel={cancel} now={now} />
            {error && <div role='alert'>{error}</div>}
            {message && (message !== 'queued' || items.length > 0) && (
                <div role='status'>{deliveryMessage(ru)[message]}</div>
            )}
            <KeptLetters
                letters={kept}
                busy={busy}
                ru={ru}
                restore={({ id, draft: next }) => {
                    // The two texts change places, so neither is lost.
                    setKept((old) =>
                        filled(draft)
                            ? old.map((k) => (k.id === id ? { id, draft } : k))
                            : old.filter((k) => k.id !== id),
                    );
                    setDraft(next);
                    setScheduled(false);
                    setError('');
                    setMessage('');
                }}
            />
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    if (!busy) void send();
                }}
            >
                {(['to', 'cc', 'subject'] as const).map((field) => (
                    <label key={field}>
                        {
                            {
                                to: ru ? 'Кому' : 'To',
                                cc: ru ? 'Копия' : 'Cc',
                                subject: ru ? 'Тема' : 'Subject',
                            }[field]
                        }
                        <input
                            className='field wide'
                            autoComplete='off'
                            required={field !== 'cc'}
                            value={draft[field]}
                            disabled={busy}
                            maxLength={field === 'subject' ? 255 : 20_000}
                            onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
                        />
                    </label>
                ))}
                <textarea
                    className='field wide'
                    rows={6}
                    required
                    maxLength={20_000}
                    aria-label={ru ? 'Текст письма' : 'Message'}
                    value={draft.body}
                    disabled={busy}
                    onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                />
                <div className='outbox-options'>
                    <label>
                        <input
                            type='checkbox'
                            checked={scheduled}
                            disabled={busy}
                            onChange={(e) => setScheduled(e.target.checked)}
                        />
                        {ru ? 'Отправить позже' : 'Schedule send'}
                    </label>
                    {scheduled ? (
                        <input
                            type='datetime-local'
                            required
                            className='field'
                            disabled={busy}
                            aria-label={ru ? 'Время отправки' : 'Send at'}
                            value={when}
                            onChange={(e) => setWhen(e.target.value)}
                        />
                    ) : (
                        <label>
                            {ru ? 'Время на отмену' : 'Undo window'}{' '}
                            <select
                                className='field'
                                disabled={busy}
                                value={undo}
                                onChange={(e) =>
                                    setUndo(Number(e.target.value) as Delivery['undo'])
                                }
                            >
                                {[10, 20, 30].map((n) => (
                                    <option value={n} key={n}>
                                        {n} {ru ? 'сек.' : 'sec.'}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                </div>
                <DeliveryFooter
                    ru={ru}
                    demo={snap.demo}
                    scheduled={scheduled}
                    disabled={busy || !account}
                />
            </form>
        </dialog>
    );
}
