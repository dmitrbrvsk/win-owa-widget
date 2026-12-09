import { Fragment, useState } from 'react';

import { MAIL_BODY_LIMIT, type MailDraft, type MailMessage } from '../shared/mail';

import { api } from './api';
import { ipcMessage } from './hooks';

export function MailComposer({
    account,
    reply,
    en,
    onClose,
    onSent,
}: {
    account: string;
    reply: MailMessage | null;
    en: boolean;
    onClose: () => void;
    onSent: () => void;
}) {
    const [to, setTo] = useState('');
    const [subject, setSubject] = useState('');
    const [body, setBody] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [uncertain, setUncertain] = useState(false);
    async function send() {
        setBusy(true);
        setError('');
        const draft: MailDraft = reply
            ? { kind: 'reply', replyToId: reply.id, body }
            : { kind: 'new', to: to.split(/[,;\s]+/).filter(Boolean), subject, body };
        try {
            const result = await api.mailSend(account, draft);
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
            <h2>
                {reply ? (en ? 'Reply' : 'Ответ на письмо') : en ? 'New email' : 'Новое письмо'}
            </h2>
            {reply ? (
                <p>
                    {en ? 'To:' : 'Кому:'}{' '}
                    {(reply.replyTo.length ? reply.replyTo : [reply.from])
                        .map((a) => a.address)
                        .join(', ')}
                    <br />
                    {reply.subject}
                </p>
            ) : (
                <Fragment>
                    <label>
                        {en
                            ? 'To (email addresses separated by commas)'
                            : 'Кому (адреса через запятую)'}
                        <input
                            className='field'
                            value={to}
                            maxLength={5200}
                            required={true}
                            disabled={busy || uncertain}
                            onChange={(e) => setTo(e.target.value)}
                        />
                    </label>
                    <label>
                        {en ? 'Subject' : 'Тема'}
                        <input
                            className='field'
                            value={subject}
                            maxLength={200}
                            required={true}
                            disabled={busy || uncertain}
                            onChange={(e) => setSubject(e.target.value)}
                        />
                    </label>
                </Fragment>
            )}
            <label>
                {en ? 'Message' : 'Текст письма'}
                <textarea
                    className='field mail-editor'
                    value={body}
                    maxLength={MAIL_BODY_LIMIT}
                    required={true}
                    disabled={busy || uncertain}
                    onChange={(e) => setBody(e.target.value)}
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
                <button type='button' className='btn' disabled={busy} onClick={onClose}>
                    {en ? 'Close draft' : 'Закрыть черновик'}
                </button>
            </div>
        </form>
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
