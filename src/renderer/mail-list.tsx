import { type MailPage } from '../shared/mail';

import { Icon } from './icons';

export function MailList({
    page,
    searching,
    error,
    selected,
    disabled,
    en,
    canBack,
    onSelect,
    onPrevious,
    onNext,
}: {
    searching: boolean;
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
        value
            ? new Date(value).toLocaleString(en ? 'en-GB' : 'ru-RU', {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
              })
            : '';
    return (
        <section className='mail-list' aria-label={en ? 'Conversations' : 'Переписки'}>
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
                            <span className='mail-from'>
                                {item.isFlagged && (
                                    <span
                                        className='mail-flag'
                                        role='img'
                                        aria-label={en ? 'Flagged' : 'С флагом'}
                                    >
                                        <Icon name='flag' size={14} />
                                    </span>
                                )}
                                {item.from.name ||
                                    item.from.address ||
                                    (en ? 'Unknown sender' : 'Неизвестный отправитель')}
                            </span>
                            <strong>{item.subject || (en ? '(No subject)' : '(Без темы)')}</strong>
                            {item.preview && <span className='mail-preview'>{item.preview}</span>}
                            <small>
                                {item.count && item.count > 1 ? `× ${item.count} · ` : ''}
                                {date(item.received)}{' '}
                                {item.hasAttachments ? (en ? ' · Attachments' : ' · Вложения') : ''}{' '}
                                {!item.isRead && (en ? ' · Unread' : ' · Не прочитано')}
                            </small>
                        </button>
                    ))
                ) : (
                    <p>
                        {searching
                            ? en
                                ? 'No matches.'
                                : 'Ничего не найдено.'
                            : en
                              ? 'No email messages on this page.'
                              : 'На этой странице нет писем.'}
                    </p>
                )
            ) : (
                <p role='status'>{en ? 'Loading…' : 'Загрузка…'}</p>
            )}
            <nav className='mail-actions' aria-label={en ? 'Pages' : 'Страницы'}>
                <button
                    type='button'
                    className='btn'
                    disabled={disabled || !canBack}
                    onClick={onPrevious}
                >
                    {en ? 'Previous' : 'Назад'}
                </button>
                <button
                    type='button'
                    className='btn'
                    disabled={disabled || (!page?.nextOffset && !page?.cursor)}
                    onClick={onNext}
                >
                    {en ? 'Next' : 'Дальше'}
                </button>
            </nav>
        </section>
    );
}
