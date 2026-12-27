import {
    canMoveTo,
    type MailEdit,
    type MailFolderView,
    type MailMessage,
    type MailSummary,
} from '../shared/mail';

const SYSTEM_ORDER = ['inbox', 'drafts', 'sentitems', 'archive', 'junkemail', 'deleteditems'];

function rank({ id }: MailFolderView) {
    const position = SYSTEM_ORDER.indexOf(id);
    return position === -1 ? SYSTEM_ORDER.length : position;
}

export function orderFolders(folders: MailFolderView[]): MailFolderView[] {
    return folders.toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

function marked(edit: Exclude<MailEdit, { action: 'move' }>) {
    return edit.action === 'read' || edit.action === 'unread'
        ? { isRead: edit.action === 'read' }
        : { isFlagged: edit.action === 'flag' };
}

export function newestMessage(messages: MailMessage[]): MailMessage | undefined {
    return messages.reduce<MailMessage | undefined>(
        (newest, message) => (!newest || message.received > newest.received ? message : newest),
        undefined,
    );
}

/** Where "Delete" may put all these messages; none when one of them is already there. */
export function trashFor(folders: MailFolderView[], messages: MailMessage[]) {
    return folders.find(
        (folder) =>
            folder.id === 'deleteditems' &&
            messages.length > 0 &&
            messages.every((message) => canMoveTo(folder, message.parentFolderId)),
    );
}

/** The list as it looks after a confirmed change, without asking the server again. */
export function applyEdit(rows: MailSummary[], id: string, edit: MailEdit): MailSummary[] {
    if (edit.action === 'move') return rows.filter((row) => row.id !== id);
    return rows.map((row) => (row.id === id ? { ...row, ...marked(edit) } : row));
}

/** A moved message got a new Exchange id, so it leaves the opened conversation. */
export function applyToThread(
    messages: MailMessage[],
    ids: string[],
    edit: MailEdit,
): MailMessage[] {
    if (edit.action === 'move') return messages.filter((message) => !ids.includes(message.id));
    return messages.map((message) =>
        ids.includes(message.id) ? { ...message, ...marked(edit) } : message,
    );
}

/** What a change of some messages means for their row, given those left in the view. */
export function rowEdit(left: MailMessage[], edit: MailEdit): MailEdit | undefined {
    switch (edit.action) {
        case 'move':
            return left.length ? undefined : edit;
        case 'read':
        case 'unread':
            return { action: left.every((message) => message.isRead) ? 'read' : 'unread' };
        default:
            return { action: left.some((message) => message.isFlagged) ? 'flag' : 'unflag' };
    }
}

/** The selected conversation while it can be read: a loaded row, or the one opened from outside. */
export function listedRow(rows: MailSummary[], selected: string, pinned: string) {
    return selected === pinned || rows.some((row) => row.id === selected) ? selected : '';
}
