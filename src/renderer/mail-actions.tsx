import { canMoveTo, type MailEdit, type MailFolderView, type MailMessage } from '../shared/mail';

import { Icon } from './icons';

export interface MailControls {
    folders: MailFolderView[];
    pending: boolean;
    change: (id: string, edit: MailEdit) => Promise<void>;
}

export function MailActions({
    message,
    en,
    controls,
    busy,
}: {
    message: MailMessage;
    en: boolean;
    controls: MailControls;
    busy: boolean;
}) {
    const { id, isRead, isFlagged, parentFolderId } = message;
    const destinations = controls.folders.filter((f) => canMoveTo(f, parentFolderId));
    const readLabel = en ? 'Mark as read' : 'Отметить прочитанным';
    const unreadLabel = en ? 'Mark as unread' : 'Отметить непрочитанным';
    const setFlag = en ? 'Flag' : 'Поставить флаг';
    const removeFlag = en ? 'Remove flag' : 'Снять флаг';
    const move = en ? 'Move to…' : 'Переместить в…';
    const disabled = controls.pending || busy;
    return (
        <div className='mail-tools'>
            <button
                type='button'
                className='btn compact'
                disabled={disabled}
                onClick={() => {
                    void controls.change(id, { action: isRead ? 'unread' : 'read' });
                }}
            >
                {isRead ? unreadLabel : readLabel}
            </button>
            <button
                type='button'
                className='btn compact'
                disabled={disabled}
                aria-pressed={!!isFlagged}
                onClick={() => {
                    void controls.change(id, { action: isFlagged ? 'unflag' : 'flag' });
                }}
            >
                <Icon name='flag' size={14} />
                {isFlagged ? removeFlag : setFlag}
            </button>
            <select
                className='field'
                aria-label={move}
                value=''
                disabled={disabled || !destinations.length}
                onChange={(e) => {
                    void controls.change(id, { action: 'move', folder: e.target.value });
                }}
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
        </div>
    );
}
