import { MAIL_PAGE_SIZE, type MailDelivery, type MailMessage, type MailPage } from './mail';

/** Fictional fixtures shared by the explicit browser and Electron demo modes only. */
export class DemoMailbox {
    private readonly messages: MailMessage[] = [
        {
            id: 'demo-mail-1',
            changeKey: 'demo-key-1',
            subject: 'Материалы к встрече команды',
            from: { name: 'Иван Иванов', address: 'i.ivanov@example.com' },
            received: new Date().toISOString(),
            isRead: false,
            hasAttachments: false,
            to: [{ name: 'Вы', address: 'you@example.com' }],
            replyTo: [],
            body: 'Коллеги, привет!\n\nПосмотрите повестку перед встречей:\n1. Итоги недели\n2. Следующие задачи\n\nЧто еще стоит обсудить?\n\nИван',
        },
        {
            id: 'demo-mail-2',
            changeKey: 'demo-key-2',
            subject: 'Проверка отображения писем',
            from: { name: 'Мария Соколова', address: 'm.sokolova@example.com' },
            received: new Date(Date.now() - 3_600_000).toISOString(),
            isRead: true,
            hasAttachments: true,
            to: [],
            replyTo: [],
            body: 'Это учебное письмо. Вложения пока не открываются.\n\nРазметка отображается только текстом: <img src="https://example.com/pixel">\n\nПисьмо не загружает внешние изображения.',
        },
    ];
    inbox(offset: number): MailPage {
        return {
            messages: this.messages
                .slice(offset, offset + MAIL_PAGE_SIZE)
                .map(({ body: _body, to: _to, replyTo: _reply, ...m }) => ({ ...m })),
        };
    }
    message(id: string): MailMessage {
        const found = this.messages.find((m) => m.id === id);
        if (!found) throw new Error('Demo message not found');
        return structuredClone(found);
    }
    // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- The demo deliberately sends and stores nothing.
    send(mail: MailDelivery): void {
        if (!mail.to.length) throw new Error('Demo recipient missing');
    }
}
