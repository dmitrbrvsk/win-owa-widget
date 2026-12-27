import { Fragment, useState } from 'react';

import {
    MAIL_BODY_LIMIT,
    type MailDraft,
    type MailMessage,
    replyAddresses,
    replyAllAddresses,
} from '../shared/mail';

import { api } from './api';
import { ipcMessage } from './hooks';
import { readRecipients } from './mail-recipients';
import { useUnsavedInput } from './unsaved-input';

export interface Compose {
    kind: MailDraft['kind'];
    source?: MailMessage;
    /** The source is the user's own letter, so the answer goes to its recipients. */
    own?: boolean;
}

const titles = {
    new: ['Новое письмо', 'New email'],
    reply: ['Ответ на письмо', 'Reply'],
    reply_all: ['Ответ всем', 'Reply to everyone'],
    forward: ['Пересылка письма', 'Forward'],
};

interface Fields {
    to: string;
    cc: string;
    subject: string;
    body: string;
}

function draftOf(
    { kind, source }: Compose,
    { subject, body }: Fields,
    { to, cc }: { to: string[]; cc: string[] },
): MailDraft {
    const people = { to, ...(cc.length > 0 && { cc }) };
    if (kind === 'new') return { kind, ...people, subject, body };
    const replyToId = source!.id;
    return kind === 'forward' ? { kind, replyToId, ...people, body } : { kind, replyToId, body };
}

export function MailComposer({
    account,
    compose,
    en,
    onClose,
    onSent,
}: {
    account: string;
    compose: Compose;
    en: boolean;
    onClose: () => void;
    onSent: () => void;
}) {
    const [fields, setFields] = useState<Fields>({ to: '', cc: '', subject: '', body: '' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [uncertain, setUncertain] = useState(false);
    const set = (patch: Partial<Fields>) => setFields((old) => ({ ...old, ...patch }));
    const typed = !!Object.values(fields).join('').trim();
    useUnsavedInput(typed);
    const close = () => {
        const question = en ? 'Discard the unsent draft?' : 'Удалить неотправленный черновик?';
        // eslint-disable-next-line no-alert -- A native question, like the one before sending.
        if (!typed || window.confirm(question)) onClose();
    };
    async function send() {
        const { problem, ...people } = readRecipients(fields.to, fields.cc, en);
        setError(problem);
        if (problem) return;
        setBusy(true);
        try {
            const result = await api.mailSend(account, draftOf(compose, fields, people));
            if (result.status === 'sent') onSent();
            if (result.status === 'uncertain') setUncertain(true);
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <form
            className='mail-compose'
            onSubmit={(e) => {
                e.preventDefault();
                void send();
            }}
        >
            <h2>{titles[compose.kind][en ? 1 : 0]}</h2>
            <Envelope
                compose={compose}
                fields={fields}
                en={en}
                disabled={busy || uncertain}
                onChange={set}
            />
            <label>
                {en ? 'Message' : 'Текст письма'}
                <textarea
                    className='field mail-editor'
                    value={fields.body}
                    maxLength={MAIL_BODY_LIMIT}
                    required={compose.kind !== 'forward'}
                    disabled={busy || uncertain}
                    onChange={(e) => set({ body: e.target.value })}
                />
            </label>
            {error && (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            )}
            <ComposeHint uncertain={uncertain} en={en} />
            <div className='mail-actions'>
                <button type='submit' className='btn primary' disabled={busy || uncertain}>
                    {busy ? (en ? 'Sending…' : 'Отправка…') : en ? 'Send' : 'Отправить'}
                </button>
                <button type='button' className='btn' disabled={busy} onClick={close}>
                    {en ? 'Close draft' : 'Закрыть черновик'}
                </button>
            </div>
        </form>
    );
}

/** Recipients and subject: typed for a new letter, shown when the original decides them. */
function Envelope({
    compose: { kind, source, own },
    fields,
    en,
    disabled,
    onChange,
}: {
    compose: Compose;
    fields: Fields;
    en: boolean;
    disabled: boolean;
    onChange: (patch: Partial<Fields>) => void;
}) {
    const typed = kind === 'new' || kind === 'forward';
    // Exchange lists a limited number of people; only these answers depend on the rest.
    const partial = source?.recipientsIncomplete && (kind === 'reply_all' || own);
    return (
        <Fragment>
            {typed ? (
                <Fragment>
                    <AddressField
                        label={
                            en
                                ? 'To (email addresses separated by commas)'
                                : 'Кому (адреса через запятую)'
                        }
                        value={fields.to}
                        required={true}
                        disabled={disabled}
                        onChange={(to) => onChange({ to })}
                    />
                    <AddressField
                        label={en ? 'Cc' : 'Копия'}
                        value={fields.cc}
                        disabled={disabled}
                        onChange={(cc) => onChange({ cc })}
                    />
                </Fragment>
            ) : (
                <p>
                    {en ? 'To:' : 'Кому:'}{' '}
                    {(kind === 'reply_all' ? replyAllAddresses : replyAddresses)(source!, own).join(
                        ', ',
                    )}
                </p>
            )}
            {!typed && partial && (
                <p className='hint'>
                    {en
                        ? 'Not all recipients are listed here. Check them in the confirmation.'
                        : 'Здесь показаны не все получатели. Проверьте список в подтверждении.'}
                </p>
            )}
            {kind === 'new' ? (
                <label>
                    {en ? 'Subject' : 'Тема'}
                    <input
                        className='field'
                        value={fields.subject}
                        maxLength={200}
                        required={true}
                        disabled={disabled}
                        onChange={(e) => onChange({ subject: e.target.value })}
                    />
                </label>
            ) : (
                <p>{source!.subject}</p>
            )}
        </Fragment>
    );
}

function AddressField({
    label,
    value,
    required = false,
    disabled,
    onChange,
}: {
    label: string;
    value: string;
    required?: boolean;
    disabled: boolean;
    onChange: (value: string) => void;
}) {
    return (
        <label>
            {label}
            <input
                className='field'
                value={value}
                maxLength={5200}
                required={required}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
            />
        </label>
    );
}

function ComposeHint({ uncertain, en }: { uncertain: boolean; en: boolean }) {
    return (
        <Fragment>
            {' '}
            {uncertain && (
                <p className='msg bad' role='alert'>
                    {en
                        ? 'Delivery is uncertain. Check Sent Items in OWA before sending again.'
                        : 'Ответ от сервера потерян: письмо могло уйти. Проверьте «Отправленные» в OWA перед повторной отправкой.'}
                </p>
            )}
            <p className='hint'>
                {en
                    ? 'A confirmation shows the recipients before sending. Drafts are kept only while this form is open.'
                    : 'Перед отправкой появится подтверждение с получателями. Черновик хранится только до закрытия формы.'}
            </p>
        </Fragment>
    );
}
