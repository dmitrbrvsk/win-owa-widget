import { type MailMessage } from '../shared/mail';

export function MailReader({
    message,
    error,
    selected,
    en,
    onReply,
}: {
    message: MailMessage | null;
    error: string;
    selected: string;
    en: boolean;
    onReply: (message: MailMessage) => void;
}) {
    if (error)
        return (
            <p className='msg bad' role='alert'>
                {error}
            </p>
        );
    if (!message)
        return (
            <p role='status'>
                {selected
                    ? en
                        ? 'Loading message…'
                        : 'Загрузка письма…'
                    : en
                      ? 'Select an email to read it.'
                      : 'Выберите письмо для чтения.'}
            </p>
        );
    return (
        <article>
            <h2>{message.subject || (en ? '(No subject)' : '(Без темы)')}</h2>
            <p>
                {message.from.name} &lt;{message.from.address}&gt;
                <br />
                {message.received &&
                    new Date(message.received).toLocaleString(en ? 'en-GB' : 'ru-RU')}
            </p>
            <button type='button' className='btn primary' onClick={() => onReply(message)}>
                {en ? 'Reply' : 'Ответить'}
            </button>
            <p className='hint'>
                {en
                    ? 'Plain text, up to 20,000 characters. Open formatting and attachments in OWA. Opening here does not mark the message as read.'
                    : 'Текст до 20 000 знаков. Оформление и вложения доступны в OWA. Открытие здесь не меняет отметку «прочитано».'}
            </p>
            <div className='mail-body'>
                {message.body || (en ? '(Empty message)' : '(Нет текста)')}
            </div>
        </article>
    );
}
