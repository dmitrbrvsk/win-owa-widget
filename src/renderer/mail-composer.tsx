import { Fragment, useEffect, useRef, useState } from 'react';

import { type Dict } from '../shared/i18n';
import {
    MAIL_BODY_LIMIT,
    type MailDraft,
    type MailMessage,
    replyAddresses,
    replyAllAddresses,
} from '../shared/mail';
import { MAIL_WINDOW_RECIPIENTS, MAIL_WINDOW_SUBJECT } from '../shared/mail-fields';
import { insertOwnLines } from '../shared/mail-free-time';
import {
    type FinishedRecipients,
    finishRecipients,
    NO_RECIPIENTS,
    type Recipients,
} from '../shared/mail-recipient-input';
import { type MailPrefill } from '../shared/mail-target';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { leftOut } from './find-time-note';
import { ipcMessage, useI18n } from './hooks';
import { FreeTimeButton } from './mail-free-time';
import { MailRecipients } from './mail-recipients';
import { useUnsavedInput } from './unsaved-input';

export interface Compose {
    kind: MailDraft['kind'];
    source?: MailMessage;
    /** The source is the user's own letter, so the answer goes to its recipients. */
    own?: boolean;
    /** What a new letter asked for from elsewhere starts with. */
    prefill?: MailPrefill;
}

const titles = {
    new: ['Новое письмо', 'New email'],
    reply: ['Ответ на письмо', 'Reply'],
    reply_all: ['Ответ всем', 'Reply to everyone'],
    forward: ['Пересылка письма', 'Forward'],
};

interface Fields {
    recipients: Recipients;
    subject: string;
    body: string;
}

/** A letter starts with the signature, leaving the lines above it to write in. */
function startFields({ prefill }: Compose, signature: string): Fields {
    return {
        recipients: prefill ? { ...NO_RECIPIENTS, to: prefill.to, cc: prefill.cc } : NO_RECIPIENTS,
        subject: prefill?.subject ?? '',
        body: signature ? `\n\n${signature}` : '',
    };
}

/** Everything a person can fill in, to tell an untouched letter from a written one. */
function written({ recipients: { to, cc, toDraft, ccDraft }, subject, body }: Fields) {
    return [to, cc, toDraft, ccDraft, subject, body].join('\n').trim();
}

type People = Extract<FinishedRecipients, { to: string[] }>;

const NOBODY: People = { to: [], cc: [] };

/** A new letter and a forward are addressed by hand; a reply takes its addresses from the letter. */
const isAddressed = (kind: MailDraft['kind']) => kind === 'new' || kind === 'forward';

function recipientProblem(problem: Exclude<FinishedRecipients, People>, t: Dict, en: boolean) {
    if ('invalid' in problem) return t.peopleBadAddress(problem.invalid);
    if ('tooMany' in problem) return t.peopleTooMany(MAIL_WINDOW_RECIPIENTS);
    return en ? 'Add a recipient.' : 'Добавьте получателя.';
}

function draftOf(
    { kind, source }: Compose,
    { subject, body }: Fields,
    { to, cc }: People,
): MailDraft {
    const people = { to, ...(cc.length > 0 && { cc }) };
    if (kind === 'new') return { kind, ...people, subject, body };
    const replyToId = source!.id;
    return kind === 'forward' ? { kind, replyToId, ...people, body } : { kind, replyToId, body };
}

export function MailComposer({
    snap,
    account,
    compose,
    en,
    onClose,
    onSent,
}: {
    snap: Snapshot;
    account: string;
    compose: Compose;
    en: boolean;
    onClose: () => void;
    onSent: () => void;
}) {
    const { t } = useI18n(snap);
    const [start] = useState(() => startFields(compose, snap.settings.mailSignature));
    const [fields, setFields] = useState(start);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [uncertain, setUncertain] = useState(false);
    const editor = useRef<HTMLTextAreaElement>(null);
    // A filled field starts with the caret at its end, below the signature.
    useEffect(() => editor.current?.setSelectionRange(0, 0), []);
    const set = (patch: Partial<Fields>) => setFields((old) => ({ ...old, ...patch }));
    const typed = written(fields) !== written(start);
    useUnsavedInput(typed);
    const close = () => {
        const question = en ? 'Discard the unsent draft?' : 'Удалить неотправленный черновик?';
        // eslint-disable-next-line no-alert -- A native question, like the one before sending.
        if (!typed || window.confirm(question)) onClose();
    };
    /** Reads the field itself: the letter may have changed while the text was on its way. */
    function insert(text: string) {
        const field = editor.current;
        if (!field || field.disabled) return;
        const next = insertOwnLines(field.value, text, field.selectionStart);
        if (!next) {
            setError(en ? 'The letter is too long.' : 'Письмо получается слишком длинным.');
            return;
        }
        // Written into the field first: React finds the value in place and leaves the caret alone.
        field.value = next.body;
        field.setSelectionRange(next.caret, next.caret);
        // The button was disabled while reading, so focus fell to the page.
        if (document.activeElement === document.body) field.focus();
        set({ body: next.body });
    }
    async function send() {
        const people = isAddressed(compose.kind) ? finishRecipients(fields.recipients) : NOBODY;
        if (!('to' in people)) {
            setError(recipientProblem(people, t, en));
            return;
        }
        setBusy(true);
        setError('');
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
            {compose.prefill?.left && <p className='hint'>{leftOut(compose.prefill.left, en)}</p>}
            <Envelope
                snap={snap}
                compose={compose}
                fields={fields}
                en={en}
                disabled={busy || uncertain}
                onChange={set}
                onRecipients={(update) =>
                    setFields((old) => ({ ...old, recipients: update(old.recipients) }))
                }
            />
            <label>
                {en ? 'Message' : 'Текст письма'}
                <textarea
                    ref={editor}
                    className='field mail-editor'
                    value={fields.body}
                    maxLength={MAIL_BODY_LIMIT}
                    required={compose.kind !== 'forward'}
                    disabled={busy || uncertain}
                    onChange={(e) => set({ body: e.target.value })}
                />
            </label>
            <FreeTimeButton
                snap={snap}
                en={en}
                disabled={busy || uncertain}
                onText={insert}
                onError={setError}
            />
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
    snap,
    compose: { kind, source, own },
    fields,
    en,
    disabled,
    onChange,
    onRecipients,
}: {
    snap: Snapshot;
    compose: Compose;
    fields: Fields;
    en: boolean;
    disabled: boolean;
    onChange: (patch: Partial<Fields>) => void;
    onRecipients: (update: (old: Recipients) => Recipients) => void;
}) {
    const addressed = isAddressed(kind);
    // Exchange lists a limited number of people; only these answers depend on the rest.
    const partial = source?.recipientsIncomplete && (kind === 'reply_all' || own);
    return (
        <Fragment>
            {addressed ? (
                <MailRecipients
                    snap={snap}
                    en={en}
                    value={fields.recipients}
                    disabled={disabled}
                    onChange={onRecipients}
                />
            ) : (
                <p>
                    {en ? 'To:' : 'Кому:'}{' '}
                    {(kind === 'reply_all' ? replyAllAddresses : replyAddresses)(source!, own).join(
                        ', ',
                    )}
                </p>
            )}
            {!addressed && partial && (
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
                        maxLength={MAIL_WINDOW_SUBJECT}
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
