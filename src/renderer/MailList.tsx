import { type MailPage } from '../shared/mail';

export function MailList({
    page,
    error,
    selected,
    disabled,
    en,
    canBack,
    onSelect,
    onPrevious,
    onNext,
}: {
    page: MailPage | null;
    error: string;
    selected: string;
    disabled: boolean;
    en: boolean;
    canBack: boolean;
    onSelect: (id: string) => void;
    onPrevious: () => void;
    onNext: () => void;
}) {
    const date = (value: string) =>
        value ? new Date(value).toLocaleString(en ? 'en-GB' : 'ru-RU') : '';
    return (
        <section className='mail-list' aria-label={en ? 'Inbox' : 'Входящие'}>
            <h2>{en ? 'Inbox' : 'Входящие'}</h2>
            {error ? (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            ) : page ? (
                page.messages.length ? (
                    page.messages.map((item) => (
                        <button
                            type='button'
                            key={item.id}
                            className={`mail-row${selected === item.id ? ' selected' : ''}${item.isRead ? '' : ' unread'}`}
                            aria-pressed={selected === item.id}
                            disabled={disabled}
                            onClick={() => onSelect(item.id)}
                        >
                            <span>
                                {item.from.name ||
                                    item.from.address ||
                                    (en ? 'Unknown sender' : 'Неизвестный отправитель')}
                            </span>
                            <strong>{item.subject || (en ? '(No subject)' : '(Без темы)')}</strong>
                            <small>
                                {date(item.received)}{' '}
                                {item.hasAttachments ? (en ? ' · Attachments' : ' · Вложения') : ''}{' '}
                                {!item.isRead && (en ? ' · Unread' : ' · Не прочитано')}
                            </small>
                        </button>
                    ))
                ) : (
                    <p>{en ? 'No email messages on this page.' : 'На этой странице нет писем.'}</p>
                )
            ) : (
                <p role='status'>{en ? 'Loading…' : 'Загрузка…'}</p>
            )}
            <nav className='mail-actions' aria-label={en ? 'Inbox pages' : 'Страницы входящих'}>
                <button
                    type='button'
                    className='btn'
                    disabled={disabled || !page || !canBack}
                    onClick={onPrevious}
                >
                    {en ? 'Previous' : 'Назад'}
                </button>
                <button
                    type='button'
                    className='btn'
                    disabled={disabled || !page?.nextOffset}
                    onClick={onNext}
                >
                    {en ? 'Next' : 'Дальше'}
                </button>
            </nav>
        </section>
    );
}
