import {
    type MailDelivery,
    mailId,
    type MailMessage,
    mailOffset,
    type MailPage,
    type MailSendResult,
    parseMailDraft,
    replyDelivery,
} from '../shared/mail';

import { MailDeliveryUncertainError } from './owa/ewsMail';
import { RequestGate } from './limits';
import { SlidingWindow } from './meetingGate';

export interface MailBackend {
    mailInbox: (offset: number) => Promise<MailPage>;
    mailMessage: (id: string) => Promise<MailMessage>;
    sendMail: (input: MailDelivery, beforeSend?: () => void) => Promise<void>;
}
export interface MailContext {
    key: string;
    label: string;
    backend: MailBackend;
    check(): void;
}
export function createMailLimits() {
    return {
        reads: new RequestGate(2, 60, 60_000),
        sends: new RequestGate(1, 20, 3_600_000),
        recipients: new SlidingWindow(100, 3_600_000),
    };
}
/** One window, one selected mailbox. No content is written to disk or broadcast in snapshots. */
export class MailSession {
    private epoch = 0;
    private owner = '';
    private readonly loaded = new Map<string, number>();

    constructor(
        private readonly capture: (account: unknown) => MailContext,
        private readonly confirm: (context: MailContext, mail: MailDelivery) => Promise<boolean>,
        private readonly limits = createMailLimits(),
    ) {}

    invalidate() {
        this.epoch += 1;
        this.owner = '';
        this.loaded.clear();
    }

    private context(account: unknown) {
        const ctx = this.capture(account);
        ctx.check();
        if (ctx.key !== this.owner) {
            this.invalidate();
            this.owner = ctx.key;
        }
        const { epoch } = this;
        return {
            ...ctx,
            check: () => {
                ctx.check();
                if (epoch !== this.epoch)
                    throw new Error('Почтовый аккаунт изменился / Mail account changed');
            },
        };
    }
    private requireLoaded(id: string) {
        if ((this.loaded.get(id) ?? 0) < Date.now())
            throw new Error('Обновите список писем / Refresh the inbox');
    }
    async inbox(account: unknown, rawOffset: unknown): Promise<MailPage> {
        const offset = mailOffset(rawOffset);
        const ctx = this.context(account);
        const release = this.limits.reads.enter();
        try {
            const page = await ctx.backend.mailInbox(offset);
            ctx.check();
            if (offset === 0) this.loaded.clear();
            for (const message of page.messages)
                this.loaded.set(message.id, Date.now() + 5 * 60_000);
            while (this.loaded.size > 150) this.loaded.delete(this.loaded.keys().next().value!);
            return page;
        } finally {
            release();
        }
    }
    async message(account: unknown, rawId: unknown): Promise<MailMessage> {
        const ctx = this.context(account);
        const id = mailId(rawId);
        this.requireLoaded(id);
        const release = this.limits.reads.enter();
        try {
            const message = await ctx.backend.mailMessage(id);
            ctx.check();
            return message;
        } finally {
            release();
        }
    }
    async send(account: unknown, raw: unknown): Promise<MailSendResult> {
        const draft = parseMailDraft(raw);
        const ctx = this.context(account);
        const release = this.limits.sends.enter();
        try {
            let mail: MailDelivery;
            if (draft.kind === 'reply') {
                this.requireLoaded(draft.replyToId);
                const message = await ctx.backend.mailMessage(draft.replyToId);
                ctx.check();
                mail = replyDelivery(message, draft.body);
            } else mail = { to: draft.to, subject: draft.subject, body: draft.body };
            if (!this.limits.recipients.allows(Date.now(), mail.to.length))
                throw new Error('Слишком много получателей / Too many recipients');
            if (!(await this.confirm(ctx, mail))) return { status: 'cancelled' };
            ctx.check();
            this.limits.recipients.take(Date.now(), mail.to.length);
            try {
                await ctx.backend.sendMail(mail, ctx.check);
            } catch (error) {
                if (error instanceof MailDeliveryUncertainError) return { status: 'uncertain' };
                throw error;
            }
            return { status: 'sent' };
        } finally {
            release();
        }
    }
}
