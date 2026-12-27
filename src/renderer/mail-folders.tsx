import { type MailFolderView } from '../shared/mail';

import { orderFolders } from './mail-rows';
import { CLASSIC_FOLDER } from './use-mail-list';

function folderChoices(folders: MailFolderView[], en: boolean) {
    const choices = folders.some((f) => f.id === 'inbox')
        ? folders
        : [{ id: 'inbox', name: en ? 'Inbox' : 'Входящие', unread: 0 }, ...folders];
    const unnamed = en ? 'Unnamed folder' : 'Папка без названия';
    return orderFolders(choices).map((f) => ({ ...f, name: f.name || unnamed }));
}

/** A column of folders, replaced by a select when the window is narrow. */
export function MailFolders({
    folders,
    current,
    locked,
    en,
    onSelect,
}: {
    folders: MailFolderView[];
    current: string;
    locked: boolean;
    en: boolean;
    onSelect: (id: string) => void;
}) {
    const choices = folderChoices(folders, en);
    const classic = en ? 'Inbox · individual messages (EWS)' : 'Входящие · по письмам (EWS)';
    const item = (id: string) => ({
        className: 'mail-folder',
        disabled: locked,
        'aria-current': current === id ? ('true' as const) : undefined,
        onClick: () => onSelect(id),
    });
    return (
        <nav className='mail-nav' aria-label={en ? 'Folders' : 'Папки'}>
            <select
                className='field'
                disabled={locked}
                aria-label={en ? 'Folder' : 'Папка'}
                value={current}
                onChange={(e) => onSelect(e.target.value)}
            >
                {choices.map((f) => (
                    <option key={f.id} value={f.id}>
                        {f.name}
                        {f.unread ? ` (${f.unread})` : ''}
                    </option>
                ))}
                <option value={CLASSIC_FOLDER}>{classic}</option>
            </select>
            <ul className='mail-folders'>
                {choices.map((f) => (
                    <li key={f.id}>
                        <button type='button' {...item(f.id)}>
                            <span className='mail-folder-name'>{f.name}</span>
                            {f.unread > 0 && <span className='mail-count'>{f.unread}</span>}
                        </button>
                    </li>
                ))}
                <li>
                    <button type='button' {...item(CLASSIC_FOLDER)}>
                        {classic}
                    </button>
                </li>
            </ul>
        </nav>
    );
}
