import { Fragment, useState } from 'react';

import { type FileAction } from '../shared/calendar-types';
import { type MailMessage, type MailReplyKind } from '../shared/mail';

import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';
import { linkify } from './linkify';
import { MailActions, type MailControls } from './mail-actions';
import { AttachmentList } from './meeting-files';

const replies: Array<[MailReplyKind, string, string, string]> = [
    ['reply', 'reply', 'Ответить', 'Reply'],
    ['reply_all', 'reply-all', 'Ответить всем', 'Reply all'],
    ['forward', 'forward', 'Переслать', 'Forward'],
];

export function MailReader({
    message: initial,
    account,
    en,
    controls,
    classic,
    collapsed,
    onReply,
}: {
    message: MailMessage;
    account: string;
    en: boolean;
    controls: MailControls;
    /** The one-message-at-a-time view can only answer the sender. */
    classic: boolean;
    /** Older messages of a conversation start as one line. */
    collapsed: boolean;
    onReply: (kind: MailReplyKind, message: MailMessage) => void;
}) {
    const [open, setOpen] = useState(!collapsed);
    // A message that becomes the newest, as when the one after it is deleted, opens by itself.
    if (!collapsed && !open) setOpen(true);
    const [expanded, setExpanded] = useState<MailMessage>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    // Marks and folder follow the conversation even after the full message was loaded on request.
    const { isRead, isFlagged, parentFolderId } = initial;
    const message = expanded ? { ...expanded, isRead, isFlagged, parentFolderId } : initial;
    const load = () => api.mailMessage(account, initial.id);
    function files(action: FileAction, file?: string) {
        let repeated = false;
        return controls.fresh(async () => {
            // Listing again forgot the full message, so it is loaded again before the repeat.
            if (repeated && expanded) await load();
            repeated = true;
            return api.mailFiles(account, initial.id, action, file);
        });
    }
    async function attempt(action: () => Promise<void>) {
        setBusy(true);
        setError('');
        try {
            await action();
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    const expand = () => attempt(async () => setExpanded(await controls.fresh(load)));
    const findTime = () =>
        attempt(() => controls.fresh(() => api.mailFindTime(account, initial.id)));
    if (!open) return <Collapsed message={message} en={en} onOpen={() => setOpen(true)} />;
    return (
        <article>
            <h2>{message.subject || (en ? '(No subject)' : '(Без темы)')}</h2>
            <div className='mail-sender'>
                <Sender message={message} en={en} />
                {!message.isDraft && (
                    <Replies
                        en={en}
                        classic={classic}
                        busy={busy}
                        pending={controls.pending}
                        onReply={(kind) => onReply(kind, message)}
                        onMeeting={() => {
                            void findTime();
                        }}
                    />
                )}
            </div>
            <MailActions messages={[message]} controls={controls} en={en} busy={busy} />
            {!!message.attachments?.length && (
                <AttachmentList files={message.attachments} lang={en ? 'en' : 'ru'} load={files} />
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
                {message.body
                    ? linkify(message.body, (url) => {
                          void api.mailOpenLink(url).catch((e) => setError(ipcMessage(e)));
                      })
                    : en
                      ? '(Empty message)'
                      : '(Нет текста)'}
            </div>
        </article>
    );
}

/** Answering the letter, and finding a time to meet its people. */
function Replies({
    en,
    classic,
    busy,
    pending,
    onReply,
    onMeeting,
}: {
    en: boolean;
    classic: boolean;
    busy: boolean;
    pending: boolean;
    onReply: (kind: MailReplyKind) => void;
    onMeeting: () => void;
}) {
    return (
        <div className='mail-replies'>
            {replies.slice(0, classic ? 1 : replies.length).map(([kind, icon, ru, english]) => (
                <button
                    key={kind}
                    type='button'
                    className='btn compact'
                    disabled={pending}
                    onClick={() => onReply(kind)}
                >
                    <Icon name={icon} size={14} />
                    {en ? english : ru}
                </button>
            ))}
            {!classic && (
                <button
                    type='button'
                    className='btn compact'
                    disabled={busy || pending}
                    onClick={onMeeting}
                >
                    <Icon name='calendar' size={14} />
                    {en ? 'Meeting' : 'Встреча'}
                </button>
            )}
        </div>
    );
}

function senderName({ from }: MailMessage, en: boolean) {
    return from.name || from.address || (en ? 'Unknown sender' : 'Неизвестный отправитель');
}

function received({ received: date }: MailMessage, en: boolean) {
    return date && new Date(date).toLocaleString(en ? 'en-GB' : 'ru-RU');
}

function Collapsed({
    message,
    en,
    onOpen,
}: {
    message: MailMessage;
    en: boolean;
    onOpen: () => void;
}) {
    return (
        <button type='button' className='mail-collapsed' onClick={onOpen}>
            <strong>{senderName(message, en)}</strong>
            <span className='mail-preview'>{message.body.split('\n', 1)[0]}</span>
            <small>{received(message, en)}</small>
        </button>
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
            <strong>{senderName(message, en)}</strong>
            {message.from.address && message.from.name !== message.from.address && (
                <span> &lt;{message.from.address}&gt;</span>
            )}
            <p className='hint'>{received(message, en)}</p>
            <Recipients message={message} en={en} />
        </div>
    );
}

function Recipients({ message, en }: { message: MailMessage; en: boolean }) {
    const lines = [
        { label: en ? 'To' : 'Кому', people: message.to },
        { label: en ? 'Cc' : 'Копия', people: message.cc },
    ];
    return (
        <Fragment>
            {lines
                .filter(({ people }) => people.length > 0)
                .map(({ label, people }) => (
                    <p
                        key={label}
                        className='hint'
                        title={people.map((person) => person.address).join(', ')}
                    >
                        {label}: {people.map((person) => person.name || person.address).join(', ')}
                    </p>
                ))}
            {message.recipientsIncomplete && (
                <p className='hint'>
                    {en ? 'Not all recipients are shown' : 'Показаны не все получатели'}
                </p>
            )}
        </Fragment>
    );
}
