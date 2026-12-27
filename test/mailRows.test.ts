import { expect, it } from 'vitest';

import { applyEdit, orderFolders } from '../src/renderer/mail-rows';
import { type MailSummary } from '../src/shared/mail';

const folder = (id: string, name: string) => ({ id, name, unread: 0 });

it('lists system folders first in a fixed order and the others by name', () => {
    const folders = [
        folder('b', 'Проекты'),
        folder('deleteditems', 'Удаленные'),
        folder('junkemail', 'Спам'),
        folder('a', 'Отчёты'),
        folder('archive', 'Архив'),
        folder('sentitems', 'Отправленные'),
        folder('drafts', 'Черновики'),
        folder('inbox', 'Входящие'),
    ];
    expect(orderFolders(folders).map((f) => f.id)).toEqual([
        'inbox',
        'drafts',
        'sentitems',
        'archive',
        'junkemail',
        'deleteditems',
        'a',
        'b',
    ]);
});

const row = (id: string): MailSummary => ({
    id,
    changeKey: '',
    subject: id,
    from: { name: '', address: '' },
    received: '',
    isRead: false,
    isFlagged: false,
    hasAttachments: false,
});

it('removes a moved row and applies a mark to the edited row only', () => {
    const rows = [row('one'), row('two')];
    expect(applyEdit(rows, 'one', { action: 'move', folder: 'archive' })).toEqual([row('two')]);
    expect(applyEdit(rows, 'one', { action: 'read' })[0].isRead).toBe(true);
    expect(applyEdit(rows, 'two', { action: 'flag' })[1].isFlagged).toBe(true);
    expect(applyEdit(rows, 'two', { action: 'flag' })[0]).toEqual(row('one'));
});
