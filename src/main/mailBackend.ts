import { DemoMailbox } from '../shared/mailDemo';

import { type OwaClient } from './owa/client';
import { type MailBackend } from './mailSession';

export function createMailBackend(deps: {
    demo: () => boolean;
    allowed(): boolean;
    request<T>(call: (client: OwaClient) => Promise<T>): Promise<T>;
}): MailBackend {
    let demo: DemoMailbox | undefined;
    const check = () => {
        if (!deps.allowed())
            throw new Error('Почта выключена или скрыта / Mail is disabled or private');
    };
    return {
        async mailInbox(offset) {
            check();
            const page = deps.demo()
                ? (demo ??= new DemoMailbox()).inbox(offset)
                : await deps.request((client) => client.mail.mailInbox(offset));
            check();
            return page;
        },
        async mailMessage(id) {
            check();
            const message = deps.demo()
                ? (demo ??= new DemoMailbox()).message(id)
                : await deps.request((client) => client.mail.mailMessage(id));
            check();
            return message;
        },
        async sendMail(input, beforeSend) {
            check();
            if (deps.demo()) {
                demo ??= new DemoMailbox();
                demo.send(input);
                return;
            }
            return deps.request((client) =>
                client.mail.sendMail(input, () => {
                    check();
                    beforeSend?.();
                }),
            );
        },
    };
}
