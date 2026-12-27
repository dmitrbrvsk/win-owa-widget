import { type AutoReply } from './auto-reply';
import {
    canMoveTo,
    MAIL_PAGE_SIZE,
    type MailCheck,
    type MailEdit,
    type MailFilter,
    type MailMessage,
    type MailPage,
    type MailSummary,
    type MailThreadView,
} from './mail';

const MATCHES: Record<MailFilter, (row: MailSummary) => boolean> = {
    all: () => true,
    unread: (row) => !row.isRead,
    attachments: (row) => row.hasAttachments,
    flagged: (row) => !!row.isFlagged,
};

/** Whose mailbox the demo is. */
export const DEMO_ADDRESS = 'you@example.com';

/** Fictional fixtures shared by the explicit browser and Electron demo modes only. */
export class DemoMailbox {
    private reply: AutoReply = {
        state: 'on',
        message: 'Я в отпуске, отвечу после возвращения.',
        external: false,
    };
    private readonly notes = 'Повестка встречи\n1. Итоги недели\n2. Следующие задачи';
    private readonly messages: MailMessage[] = [
        {
            id: 'demo-mail-1',
            parentFolderId: 'inbox',
            changeKey: 'demo-key-1',
            subject: 'Материалы к встрече команды',
            from: { name: 'Иван Иванов', address: 'i.ivanov@example.com' },
            received: new Date().toISOString(),
            isRead: false,
            isImportant: true,
            hasAttachments: false,
            to: [{ name: 'Вы', address: DEMO_ADDRESS }],
            cc: [],
            replyTo: [],
            body: 'Коллеги, привет!\n\nПосмотрите повестку перед встречей:\n1. Итоги недели\n2. Следующие задачи\n\nЧто еще стоит обсудить?\n\nИван',
        },
        {
            id: 'demo-mail-2',
            parentFolderId: 'inbox',
            changeKey: 'demo-key-2',
            subject: 'Проверка отображения писем',
            from: { name: 'Мария Соколова', address: 'm.sokolova@example.com' },
            received: new Date(Date.now() - 3_600_000).toISOString(),
            isRead: true,
            hasAttachments: true,
            attachments: [
                {
                    id: 'notes',
                    name: 'Повестка.txt',
                    contentType: 'text/plain',
                    size: new TextEncoder().encode(this.notes).length,
                },
            ],
            to: [],
            cc: [],
            replyTo: [],
            body: 'Это учебное письмо. Повестка приложена отдельным файлом.\n\nРазметка отображается только текстом: <img src="https://example.com/pixel">\n\nПисьмо не загружает внешние изображения.',
        },
    ];
    private readonly sent: MailMessage = {
        ...this.messages[0],
        id: 'demo-mail-3',
        parentFolderId: 'sentitems',
        changeKey: 'demo-key-3',
        isRead: true,
        from: { name: 'Вы', address: DEMO_ADDRESS },
        to: [this.messages[0].from],
        received: new Date(Date.now() - 7_200_000).toISOString(),
        body: 'Иван, пришлите, пожалуйста, материалы к встрече команды.',
    };

    private readonly all = [...this.messages, this.sent];

    folders() {
        return [
            { id: 'inbox', name: 'Входящие' },
            { id: 'sentitems', name: 'Отправленные' },
            { id: 'archive', name: 'Архив' },
            { id: 'deleteditems', name: 'Удаленные' },
        ].map((f) => ({
            ...f,
            unread: this.all.filter((m) => m.parentFolderId === f.id && !m.isRead).length,
        }));
    }

    unread(): MailCheck {
        return {
            unread: this.folders().find((folder) => folder.id === 'inbox')!.unread,
            items: this.list('inbox', '').messages.filter((message) => !message.isRead),
        };
    }

    change(id: string, edit: MailEdit) {
        const item = this.all.find((m) => m.id === id);
        if (!item) throw new Error('Demo message not found');
        if (edit.action === 'move') {
            const folder = this.folders().find((f) => f.id === edit.folder);
            if (!folder || !canMoveTo(folder, item.parentFolderId))
                throw new Error('Invalid folder');
            item.parentFolderId = folder.id;
        } else if (edit.action === 'read' || edit.action === 'unread')
            item.isRead = edit.action === 'read';
        else item.isFlagged = edit.action === 'flag';
        return { id, changeKey: item.changeKey };
    }

    list(folder: string, query: string, filter: MailFilter = 'all'): MailPage {
        const visible = this.all.filter(
            (m) => folder === 'msgfolderroot' || m.parentFolderId === folder,
        );
        const conversations = new Map<string, MailMessage[]>();
        for (const item of visible) {
            const id = item.id === this.sent.id ? 'demo-mail-1' : item.id;
            const group = conversations.get(id) ?? [];
            group.push(item);
            conversations.set(id, group);
        }
        const messages: MailPage['messages'] = [];
        for (const [id, items] of conversations) {
            const thread = this.thread(id).messages;
            if (
                thread.every(
                    (m) =>
                        ![m.subject, m.body, m.from.name, m.from.address]
                            .join(' ')
                            .toLowerCase()
                            .includes(query.toLowerCase()),
                )
            )
                continue;
            const [row] = items;
            messages.push({
                id,
                changeKey: row.changeKey,
                subject: row.subject,
                from: row.from,
                received: row.received,
                hasAttachments: items.some((m) => m.hasAttachments),
                preview: row.body.split('\n', 1)[0],
                count: thread.length,
                isRead: items.every((m) => m.isRead),
                isFlagged: items.some((m) => m.isFlagged),
                isImportant: items.some((m) => m.isImportant),
            });
        }
        return { messages: messages.filter(MATCHES[filter]) };
    }

    autoReply(): AutoReply {
        return { ...this.reply };
    }

    disableAutoReply() {
        this.reply = { ...this.reply, state: 'off' };
    }

    thread(id: string): MailThreadView {
        return {
            messages:
                id === 'demo-mail-2'
                    ? [this.message(id)]
                    : [
                          this.message(id === this.sent.id ? 'demo-mail-1' : id),
                          this.message(this.sent.id),
                      ],
        };
    }

    attachment(id: string) {
        if (id !== 'notes') throw new Error('Demo file unavailable');
        return this.notes;
    }

    inbox(offset: number): MailPage {
        return {
            messages: this.all
                .filter((m) => m.parentFolderId === 'inbox')
                .slice(offset, offset + MAIL_PAGE_SIZE)
                .map(
                    ({
                        body: _body,
                        to: _to,
                        cc: _cc,
                        replyTo: _reply,
                        attachments: _files,
                        ...m
                    }) => ({
                        ...m,
                    }),
                ),
        };
    }
    message(id: string): MailMessage {
        const found = this.all.find((m) => m.id === id);
        if (!found) throw new Error('Demo message not found');
        return structuredClone(found);
    }
}
