import { type MailMessage, type MailReplyKind, type MailThreadView } from '../shared/mail';

import { Icon } from './icons';
import { type MailControls } from './mail-actions';
import { MailReader } from './mail-reader';

export function Thread({
    account,
    en,
    selected,
    thread,
    controls,
    classic,
    onReply,
}: {
    account: string;
    en: boolean;
    selected: string;
    thread?: { items?: MailThreadView; error?: string };
    controls: MailControls;
    classic: boolean;
    onReply: (kind: MailReplyKind, message: MailMessage) => void;
}) {
    if (!selected)
        return (
            <div className='mail-empty'>
                <Icon name='mail' size={48} />
                <h2>{en ? 'Select a conversation' : 'Выберите переписку'}</h2>
                <p>
                    {en
                        ? 'Opening a message keeps its read status.'
                        : 'При открытии статус прочтения сохранится.'}
                </p>
            </div>
        );
    if (thread?.error)
        return (
            <p className='msg bad' role='alert'>
                {thread.error}
            </p>
        );
    if (!thread?.items) return <p role='status'>{en ? 'Loading…' : 'Загрузка…'}</p>;
    const { messages, incomplete } = thread.items;
    if (!messages.length) return <p>{en ? 'Message unavailable' : 'Письмо недоступно'}</p>;
    return (
        <div className='mail-thread'>
            {(messages.length > 1 || incomplete) && (
                <p className='hint'>
                    {en ? 'Latest messages' : 'Последние письма'} · {messages.length}
                    {incomplete &&
                        (en ? ' · Partial conversation' : ' · Цепочка показана частично')}
                </p>
            )}
            {messages.map((message) => (
                <MailReader
                    key={message.id}
                    account={account}
                    message={message}
                    en={en}
                    controls={controls}
                    classic={classic}
                    onReply={onReply}
                />
            ))}
        </div>
    );
}
