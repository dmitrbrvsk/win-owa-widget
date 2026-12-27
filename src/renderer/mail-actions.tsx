import { canMoveTo, type MailEdit, type MailFolderView, type MailMessage } from '../shared/mail';

import { Icon } from './icons';
import { trashFor } from './mail-rows';

export interface MailControls {
    folders: MailFolderView[];
    pending: boolean;
    change: (ids: string[], edit: MailEdit) => unknown;
    /** Repeats a request once after listing again what the main process has forgotten. */
    fresh: <T>(run: () => Promise<T>) => Promise<T>;
}

/** The same buttons for one message and for the messages of a conversation. */
export function MailActions({
    messages,
    en,
    controls,
    busy,
}: {
    messages: MailMessage[];
    en: boolean;
    controls: MailControls;
    busy: boolean;
}) {
    const ids = messages.map((message) => message.id);
    const isRead = messages.every((message) => message.isRead);
    const isFlagged = messages.some((message) => message.isFlagged);
    const destinations = controls.folders.filter((folder) =>
        messages.every((message) => canMoveTo(folder, message.parentFolderId)),
    );
    const trash = trashFor(controls.folders, messages);
    const readLabel = en ? 'Mark as read' : 'Отметить прочитанным';
    const unreadLabel = en ? 'Mark as unread' : 'Отметить непрочитанным';
    const setFlag = en ? 'Flag' : 'Поставить флаг';
    const removeFlag = en ? 'Remove flag' : 'Снять флаг';
    const move = en ? 'Move to…' : 'Переместить в…';
    const disabled = controls.pending || busy;
    const change = (edit: MailEdit) => {
        void controls.change(ids, edit);
    };
    return (
        <div className='mail-tools'>
            <button
                type='button'
                className='btn compact'
                disabled={disabled}
                onClick={() => change({ action: isRead ? 'unread' : 'read' })}
            >
                {isRead ? unreadLabel : readLabel}
            </button>
            <button
                type='button'
                className='btn compact'
                disabled={disabled}
                aria-pressed={isFlagged}
                onClick={() => change({ action: isFlagged ? 'unflag' : 'flag' })}
            >
                <Icon name='flag' size={14} />
                {isFlagged ? removeFlag : setFlag}
            </button>
            <select
                className='field'
                aria-label={move}
                value=''
                disabled={disabled || !destinations.length}
                onChange={(e) => change({ action: 'move', folder: e.target.value })}
            >
                <option value='' disabled>
                    {move}
                </option>
                {destinations.map((f) => (
                    <option key={f.id} value={f.id}>
                        {f.name}
                    </option>
                ))}
            </select>
            {trash && (
                <button
                    type='button'
                    className='btn compact'
                    disabled={disabled}
                    onClick={() => change({ action: 'move', folder: trash.id })}
                >
                    <Icon name='trash' size={14} />
                    {en ? 'Delete' : 'Удалить'}
                </button>
            )}
        </div>
    );
}
