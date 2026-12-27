import { useState } from 'react';

import { type MailMessage, type MailReplyKind } from '../shared/mail';

import { api } from './api';
import { ipcMessage } from './hooks';
import { MailActions, type MailControls } from './mail-actions';
import { AttachmentList } from './meeting-files';

const replies: Array<[MailReplyKind, string, string]> = [
    ['reply', 'Ответить', 'Reply'],
    ['reply_all', 'Ответить всем', 'Reply all'],
    ['forward', 'Переслать', 'Forward'],
];

export function MailReader({
    message: initial,
    account,
    en,
    controls,
    classic,
    onReply,
}: {
    message: MailMessage;
    account: string;
    en: boolean;
    controls: MailControls;
    /** The one-message-at-a-time view can only answer the sender. */
    classic: boolean;
    onReply: (kind: MailReplyKind, message: MailMessage) => void;
}) {
    const [expanded, setExpanded] = useState<MailMessage>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const message = expanded ?? initial;
    async function expand() {
        setBusy(true);
        setError('');
        try {
            setExpanded(await api.mailMessage(account, initial.id));
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <article>
            <h2>{message.subject || (en ? '(No subject)' : '(Без темы)')}</h2>
            <div className='mail-sender'>
                <Sender message={message} en={en} />
                {!message.isDraft && (
                    <div className='mail-replies'>
                        {replies
                            .slice(0, classic ? 1 : replies.length)
                            .map(([kind, ru, english]) => (
                                <button
                                    key={kind}
                                    type='button'
                                    className='btn compact'
                                    disabled={controls.pending}
                                    onClick={() => onReply(kind, message)}
                                >
                                    {en ? english : ru}
                                </button>
                            ))}
                    </div>
                )}
            </div>
            <MailActions message={message} controls={controls} en={en} busy={busy} />
            {!!message.attachments?.length && (
                <AttachmentList
                    files={message.attachments}
                    lang={en ? 'en' : 'ru'}
                    load={(action, id) => api.mailFiles(account, message.id, action, id)}
                />
            )}
            {error && (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            )}
            {message.canExpand ? (
                <button
                    type='button'
                    className='btn compact'
                    disabled={busy || controls.pending}
                    onClick={() => {
                        void expand();
                    }}
                >
                    {en ? 'Load message and attachments' : 'Загрузить письмо и вложения'}
                </button>
            ) : (
                isPartial(message) && (
                    <p className='hint'>
                        {en
                            ? 'Open OWA to see the full message and all attachments.'
                            : 'Полный текст и все вложения доступны в OWA.'}
                    </p>
                )
            )}
            <div className='mail-body'>
                {message.body || (en ? '(Empty message)' : '(Нет текста)')}
            </div>
        </article>
    );
}

function isPartial(message: MailMessage) {
    return (
        message.attachmentsIncomplete ||
        message.truncated ||
        (message.hasAttachments && !message.attachments?.length)
    );
}

function Sender({ message, en }: { message: MailMessage; en: boolean }) {
    return (
        <div>
            <strong>
                {message.from.name ||
                    message.from.address ||
                    (en ? 'Unknown sender' : 'Неизвестный отправитель')}
            </strong>
            {message.from.address && message.from.name !== message.from.address && (
                <span> &lt;{message.from.address}&gt;</span>
            )}
            <p className='hint'>
                {message.received &&
                    new Date(message.received).toLocaleString(en ? 'en-GB' : 'ru-RU')}
            </p>
        </div>
    );
}
