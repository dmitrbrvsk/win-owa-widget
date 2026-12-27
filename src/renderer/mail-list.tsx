import { type MailSummary } from '../shared/mail';

import { Icon } from './icons';

const NEAR_END_PX = 200;

export function MailList({
    rows,
    loading,
    error,
    hasMore,
    searching,
    selected,
    disabled,
    en,
    onSelect,
    onMore,
}: {
    rows: MailSummary[];
    loading: boolean;
    error: string;
    hasMore: boolean;
    searching: boolean;
    selected: string;
    disabled: boolean;
    en: boolean;
    onSelect: (id: string) => void;
    onMore: () => void;
}) {
    const nothing = searching
        ? en
            ? 'No matches.'
            : 'Ничего не найдено.'
        : en
          ? 'No email messages.'
          : 'Писем нет.';
    return (
        <section
            className='mail-list'
            aria-label={en ? 'Conversations' : 'Переписки'}
            onScroll={({ currentTarget: list }) => {
                const left = list.scrollHeight - list.scrollTop - list.clientHeight;
                // After a failure only the button retries, not every movement of the list.
                if (!error && left < NEAR_END_PX) onMore();
            }}
        >
            {rows.map((row) => (
                <MailRow
                    key={row.id}
                    row={row}
                    selected={selected === row.id}
                    disabled={disabled}
                    en={en}
                    onSelect={onSelect}
                />
            ))}
            {!rows.length && !loading && !error && <p>{nothing}</p>}
            {loading && <p role='status'>{en ? 'Loading…' : 'Загрузка…'}</p>}
            {error && (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            )}
            {hasMore && !loading && (
                <button type='button' className='btn' disabled={disabled} onClick={onMore}>
                    {en ? 'Show more' : 'Показать ещё'}
                </button>
            )}
        </section>
    );
}

function formatDate(value: string, en: boolean) {
    return value
        ? new Date(value).toLocaleString(en ? 'en-GB' : 'ru-RU', {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
          })
        : '';
}

function MailRow({
    row,
    selected,
    disabled,
    en,
    onSelect,
}: {
    row: MailSummary;
    selected: boolean;
    disabled: boolean;
    en: boolean;
    onSelect: (id: string) => void;
}) {
    return (
        <button
            type='button'
            className={`mail-row${selected ? ' selected' : ''}${row.isRead ? '' : ' unread'}`}
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => onSelect(row.id)}
        >
            <span className='mail-from'>
                {row.isImportant && (
                    <span
                        className='mail-important'
                        role='img'
                        aria-label={en ? 'High importance' : 'Высокая важность'}
                    >
                        !
                    </span>
                )}
                {row.isFlagged && (
                    <span className='mail-flag' role='img' aria-label={en ? 'Flagged' : 'С флагом'}>
                        <Icon name='flag' size={14} />
                    </span>
                )}
                {row.from.name ||
                    row.from.address ||
                    (en ? 'Unknown sender' : 'Неизвестный отправитель')}
            </span>
            <strong>{row.subject || (en ? '(No subject)' : '(Без темы)')}</strong>
            {row.preview && <span className='mail-preview'>{row.preview}</span>}
            <small>
                {row.count && row.count > 1 ? `× ${row.count} · ` : ''}
                {formatDate(row.received, en)}{' '}
                {row.hasAttachments ? (en ? ' · Attachments' : ' · Вложения') : ''}{' '}
                {!row.isRead && (en ? ' · Unread' : ' · Не прочитано')}
            </small>
        </button>
    );
}
