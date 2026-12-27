import { Fragment } from 'react';

import { type MailMessage, type MailReplyKind, type MailThreadView } from '../shared/mail';

import { Icon } from './icons';
import { MailActions, type MailControls } from './mail-actions';
import { MailReader } from './mail-reader';
import { newestMessage } from './mail-rows';

export function Thread({
    account,
    en,
    selected,
    thread,
    error,
    conversation,
    markRead,
    controls,
    classic,
    onReply,
    onRetry,
}: {
    account: string;
    en: boolean;
    selected: string;
    thread?: MailThreadView;
    error: string;
    /** The messages the buttons above the conversation act on. */
    conversation: MailMessage[];
    markRead: boolean;
    controls: MailControls;
    classic: boolean;
    onReply: (kind: MailReplyKind, message: MailMessage) => void;
    onRetry: () => void;
}) {
    if (!selected) return <NothingSelected en={en} markRead={markRead} />;
    if (error)
        return (
            <Fragment>
                <p className='msg bad' role='alert'>
                    {error}
                </p>
                <button type='button' className='btn compact' onClick={onRetry}>
                    {en ? 'Retry' : 'Повторить'}
                </button>
            </Fragment>
        );
    if (!thread) return <p role='status'>{en ? 'Loading…' : 'Загрузка…'}</p>;
    const { messages, incomplete } = thread;
    const newest = newestMessage(messages);
    if (!newest) return <p>{en ? 'Message unavailable' : 'Письмо недоступно'}</p>;
    // The newest message is open and has these very buttons under it.
    const repeated = conversation.length === 1 && conversation[0].id === newest.id;
    return (
        <div className='mail-thread'>
            {(messages.length > 1 || incomplete) && (
                <p className='hint'>
                    {en ? 'Latest messages' : 'Последние письма'} · {messages.length}
                    {incomplete &&
                        (en ? ' · Partial conversation' : ' · Цепочка показана частично')}
                </p>
            )}
            {conversation.length > 0 && !repeated && (
                <MailActions messages={conversation} en={en} controls={controls} busy={false} />
            )}
            {messages.map((message) => (
                <MailReader
                    key={message.id}
                    account={account}
                    message={message}
                    en={en}
                    controls={controls}
                    classic={classic}
                    collapsed={message.id !== newest.id}
                    onReply={onReply}
                />
            ))}
        </div>
    );
}

function NothingSelected({ en, markRead }: { en: boolean; markRead: boolean }) {
    const kept = en
        ? 'Opening a message keeps its read status.'
        : 'При открытии статус прочтения сохранится.';
    const marked = en
        ? 'An opened conversation is marked as read.'
        : 'Открытая переписка отмечается прочитанной.';
    return (
        <div className='mail-empty'>
            <Icon name='mail' size={48} />
            <h2>{en ? 'Select a conversation' : 'Выберите переписку'}</h2>
            <p>{markRead ? marked : kept}</p>
        </div>
    );
}
