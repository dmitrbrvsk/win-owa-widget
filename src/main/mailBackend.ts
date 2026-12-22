import { DemoMailbox } from '../shared/mailDemo';

import { type OwaClient } from './owa/client';
import { type MailBackend } from './mailSession';

export function createMailBackend(deps: {
    demo: () => boolean;
    allowed(): boolean;
    request<T>(call: (client: OwaClient) => Promise<T>, confirmed: boolean): Promise<T>;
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
                : await deps.request((client) => client.inboxTransport.mailInbox(offset), false);
            check();
            return page;
        },
        async mailMessage(id) {
            check();
            const message = deps.demo()
                ? (demo ??= new DemoMailbox()).message(id)
                : await deps.request((client) => client.inboxTransport.mailMessage(id), false);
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
            return deps.request(
                (client) =>
                    client.inboxTransport.sendMail(input, () => {
                        check();
                        beforeSend?.();
                    }),
                true,
            );
        },
    };
}
