import { type MailCheck } from '../shared/mail';
import { DemoMailbox } from '../shared/mail-demo';
import { type OutgoingMail } from '../shared/mail-fields';
import { type AppSettings } from '../shared/types';

import { type OwaClient } from './owa/client';
import { type MailClient } from './owa/mail-client';
import { mailMark } from './owa/mail-payloads';
import { type CalendarRuntime } from './calendar-runtime';
import { type MailBackend } from './mail-backend';
import {
    conversation,
    conversationList,
    expandedMessage,
    folderList,
    inboxCheck,
    originalMessage,
} from './mail-browse';
import { demoOriginal } from './mail-follow-up';

export type MailOperations = Omit<MailClient, 'send'>;

export function assertDesktopMail({ mailEnabled, privacyMode }: AppSettings) {
    if (!mailEnabled || privacyMode)
        throw new Error('Почта выключена или скрыта / Mail is disabled or private');
}

/** One instance per account. All real operations use its session, generation and request queue. */
export class MailService {
    private demo?: DemoMailbox;

    constructor(
        private readonly runtime: Pick<CalendarRuntime, 'requestMail' | 'demo' | 'settings'>,
    ) {}

    private request<T>(
        call: (client: ReturnType<OwaClient['mail']>) => Promise<T>,
        check?: () => void,
    ) {
        return this.runtime.requestMail((client) => call(client.mail(check)), check !== undefined);
    }

    run<T>(call: (client: MailOperations) => Promise<T>, check?: () => void) {
        return this.request(call, check);
    }

    /** The caller owns consent. Recheck it at the transport boundary, including after reauthentication. */
    async send(mail: OutgoingMail, check: () => void): Promise<void> {
        check();
        if (this.runtime.demo) return;
        return this.request((client) => client.send(mail), check);
    }

    private demoMailbox() {
        this.demo ??= new DemoMailbox();
        return this.demo;
    }

    private desktopGuard(check: () => void) {
        return () => {
            assertDesktopMail(this.runtime.settings);
            check();
        };
    }

    private async readDesktop<T>(
        read: (reader: ReturnType<OwaClient['mail']>) => Promise<T>,
        simulate: (demo: DemoMailbox) => T,
    ): Promise<T> {
        assertDesktopMail(this.runtime.settings);
        const result = this.runtime.demo
            ? simulate(this.demoMailbox())
            : await this.request((client) => {
                  assertDesktopMail(this.runtime.settings);
                  return read(client);
              });
        assertDesktopMail(this.runtime.settings);
        return result;
    }

    check(): Promise<MailCheck> {
        return this.readDesktop(inboxCheck, (box) => box.unread());
    }

    // Only the desktop adapter depends on the experimental inbox switch.
    readonly desktop: MailBackend = {
        folders: () => this.readDesktop(folderList, (box) => box.folders()),
        list: (folder, query, cursor, filter) =>
            this.readDesktop(
                (client) => conversationList(client, folder, query, cursor, filter),
                (box) => box.list(folder, query, filter),
            ),
        thread: (id, deleted) =>
            this.readDesktop(
                (client) => conversation(client, id, deleted),
                (box) => box.thread(id),
            ),
        expand: (id) =>
            this.readDesktop(
                (client) => expandedMessage(client, id),
                (box) => box.message(id),
            ),
        original: (id) =>
            this.readDesktop(
                (client) => originalMessage(client, id),
                (box) => demoOriginal(box.message(id)),
            ),
        change: async (refs, edit, check) => {
            const guard = this.desktopGuard(check);
            guard();
            if (this.runtime.demo)
                return refs.map((ref) => this.demoMailbox().change(ref.id, edit));
            return this.request(async (client) => {
                guard();
                if (edit.action === 'move') {
                    const results = await client.moveItems(refs, edit.folder);
                    return results.map((result) => (result.ok ? result.ref : undefined));
                }
                const updated = await client.updateItems(refs, mailMark(edit.action));
                return refs.map((ref) => updated.find((item) => item.id === ref.id));
            }, guard);
        },
        attachment: async (id, check) => {
            const guard = this.desktopGuard(check);
            guard();
            if (this.runtime.demo) return Buffer.from(this.demoMailbox().attachment(id));
            const bytes = await this.request((client) => client.attachment(id), guard);
            guard();
            return bytes;
        },
        mailInbox: (offset) =>
            this.readDesktop(
                (c) => c.mailInbox(offset),
                (d) => d.inbox(offset),
            ),
        mailMessage: (id) =>
            this.readDesktop(
                (c) => c.mailMessage(id),
                (d) => d.message(id),
            ),
        sendMail: (mail, check) => this.send(mail, this.desktopGuard(check)),
        autoReply: () =>
            this.readDesktop(
                (c) => c.autoReply(),
                (d) => d.autoReply(),
            ),
        disableAutoReply: async (check) => {
            const guard = this.desktopGuard(check);
            guard();
            if (this.runtime.demo) return this.demoMailbox().disableAutoReply();
            await this.request((client) => {
                guard();
                return client.disableAutoReply(guard);
            }, guard);
        },
    };
}
