import { type MailEdit, type MailFolderView, type MailSummary } from '../shared/mail';

const SYSTEM_ORDER = ['inbox', 'drafts', 'sentitems', 'archive', 'junkemail', 'deleteditems'];

function rank({ id }: MailFolderView) {
    const position = SYSTEM_ORDER.indexOf(id);
    return position === -1 ? SYSTEM_ORDER.length : position;
}

export function orderFolders(folders: MailFolderView[]): MailFolderView[] {
    return folders.toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** The list as it looks after a confirmed change, without asking the server again. */
export function applyEdit(rows: MailSummary[], id: string, edit: MailEdit): MailSummary[] {
    if (edit.action === 'move') return rows.filter((row) => row.id !== id);
    const patch =
        edit.action === 'read' || edit.action === 'unread'
            ? { isRead: edit.action === 'read' }
            : { isFlagged: edit.action === 'flag' };
    return rows.map((row) => (row.id === id ? { ...row, ...patch } : row));
}
