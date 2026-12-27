import {
    isOwnLetter,
    MAIL_STALE,
    type MailChangeResult,
    type MailEdit,
    type MailFolderView,
    mailId,
    type MailMessage,
    mailOffset,
    type MailPage,
    type MailSendResult,
    type MailThreadView,
    parseMailDraft,
} from '../shared/mail';
import { type MailItemRef, validMailText } from '../shared/mail-fields';
import { type ChangedRefs, MailUndo } from '../shared/mail-undo';

import { type MessageHandle } from './mcp/mail-handles';
import { WHOLE_MAILBOX } from './owa/mail-payloads';
import { type RequestGate } from './limits';
import { changeMessages, type ChangeRequest, undoMove } from './mail-changes';
import { type MailDraft as OutgoingDraft } from './mail-confirm';
import { mailFailure } from './mail-failure';
import { addresseeCount, composeMail } from './mail-follow-up';
import { createMailLimits } from './mail-limits';
import { LoadedMessages, SEEN_LIMIT } from './mail-loaded';
import { handleMeetingFiles } from './meeting-files';

export interface MailBackend {
    change(refs: MailItemRef[], edit: MailEdit, check: () => void): Promise<ChangedRefs>;
    folders(): Promise<MailFolderView[]>;
    list(folder: string, query: string, cursor?: string): Promise<MailPage>;
    thread(id: string, includeDeleted: boolean): Promise<MailThreadView>;
    expand(id: string): Promise<MailMessage>;
    attachment(id: string, check: () => void): Promise<Buffer>;
    mailInbox: (offset: number) => Promise<MailPage>;
    mailMessage: (id: string) => Promise<MailMessage>;
    original(id: string): Promise<MessageHandle>;
    sendMail: (input: OutgoingDraft, beforeSend: () => void) => Promise<void>;
}
export interface MailContext {
    key: string;
    label: string;
    backend: MailBackend;
    check: () => void;
}
/** One window, one selected mailbox. Only explicit attachment saves write files. Mail stays out of snapshots. */
export class MailSession {
    private epoch = 0;
    private owner = '';
    private readonly loaded = new LoadedMessages();
    private readonly undoable = new MailUndo();
    private readonly foldersSeen = new Map<string, MailFolderView>();
    private readonly threads = new Map<string, { until: number; deleted: boolean }>();
    private readonly cursors = new Set<string>();

    constructor(
        private readonly capture: (account: unknown) => MailContext,
        private readonly confirm: (context: MailContext, mail: OutgoingDraft) => Promise<boolean>,
        private readonly limits = createMailLimits(),
    ) {}

    invalidate() {
        this.epoch += 1;
        this.owner = '';
        this.loaded.clear();
        this.threads.clear();
        this.foldersSeen.clear();
        this.cursors.clear();
        this.undoable.clear();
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
    private async read<T>(ctx: MailContext, get: () => Promise<T>, register?: (data: T) => void) {
        const release = this.limits.reads.enter();
        try {
            const data = await get();
            ctx.check();
            register?.(data);
            return data;
        } finally {
            release();
        }
    }

    async inbox(account: unknown, rawOffset: unknown) {
        const offset = mailOffset(rawOffset);
        const ctx = this.context(account);
        return this.read(
            ctx,
            () => ctx.backend.mailInbox(offset),
            (page) => {
                if (offset === 0) this.loaded.clear();
                for (const item of page.messages) this.loaded.remember(item.id);
            },
        );
    }

    async message(account: unknown, rawId: unknown) {
        const ctx = this.context(account);
        const id = mailId(rawId);
        const item = this.loaded.require(id);
        return this.read(
            ctx,
            () => (item.canExpand ? ctx.backend.expand(id) : ctx.backend.mailMessage(id)),
            (message) => {
                if (this.loaded.require(id) !== item)
                    throw new Error('Обновите письмо / Refresh message');
                this.loaded.remember(id, message);
            },
        );
    }

    async folders(account: unknown) {
        const ctx = this.context(account);
        return this.read(
            ctx,
            () => ctx.backend.folders(),
            (rows) => {
                this.foldersSeen.clear();
                for (const folder of rows) this.foldersSeen.set(folder.id, folder);
            },
        );
    }

    async list(account: unknown, raw: unknown, query: unknown, token?: unknown) {
        const ctx = this.context(account);
        const folder = mailId(raw);
        if (typeof query !== 'string' || query.length > 200 || !validMailText(query))
            throw new Error('Invalid search');
        const text = query.trim();
        if (folder === WHOLE_MAILBOX ? !text : folder !== 'inbox' && !this.foldersSeen.has(folder))
            throw new Error('Обновите папки / Refresh folders');
        const cursor = token === undefined ? undefined : mailId(token);
        const key = (value: string) => JSON.stringify([folder, text, value]);
        if (cursor && !this.cursors.has(key(cursor))) throw new Error('Invalid page');
        return this.read(
            ctx,
            () => ctx.backend.list(folder, text, cursor),
            (page) => {
                if (page.cursor) this.cursors.add(key(page.cursor));
                while (this.cursors.size > SEEN_LIMIT)
                    this.cursors.delete(this.cursors.values().next().value!);
                const deleted = folder === 'deleteditems' || folder === WHOLE_MAILBOX;
                for (const item of page.messages) this.allowThread(item.id, deleted);
            },
        );
    }

    /** Lets the window read a conversation the background check found, listed or not. */
    admit(account: unknown, conversation: string) {
        this.context(account);
        this.allowThread(conversation, false);
    }

    private allowThread(id: string, deleted: boolean) {
        this.threads.delete(id);
        this.threads.set(id, { until: Date.now() + 300_000, deleted });
        if (this.threads.size > SEEN_LIMIT) this.threads.delete(this.threads.keys().next().value!);
    }

    async thread(account: unknown, raw: unknown) {
        const ctx = this.context(account);
        const id = mailId(raw);
        const thread = this.threads.get(id);
        if (!thread || thread.until <= Date.now()) throw new Error(MAIL_STALE);
        return this.read(
            ctx,
            () => ctx.backend.thread(id, thread.deleted),
            (result) => {
                for (const item of result.messages) this.loaded.remember(item.id, item);
            },
        );
    }

    async change(
        account: unknown,
        ids: unknown,
        action: unknown,
        folder?: unknown,
    ): Promise<MailChangeResult> {
        return this.apply(this.limits.changes, account, { ids, action, folder });
    }

    /** The quiet read mark: its own limit, so it never blocks an action of the user. */
    async seen(account: unknown, ids: unknown): Promise<void> {
        const request = { ids, action: 'read', folder: undefined, quiet: true };
        await this.apply(this.limits.marks, account, request);
    }

    private async apply(gate: RequestGate, account: unknown, request: ChangeRequest) {
        const ctx = this.context(account);
        const release = gate.enter();
        try {
            return await changeMessages(
                ctx,
                { loaded: this.loaded, folders: this.foldersSeen, undo: this.undoable },
                request,
            );
        } finally {
            release();
        }
    }

    async undo(account: unknown, token: unknown): Promise<MailChangeResult> {
        const ctx = this.context(account);
        const release = this.limits.changes.enter();
        try {
            return await undoMove(ctx, this.undoable, token);
        } finally {
            release();
        }
    }

    async files(
        account: unknown,
        raw: unknown,
        action: unknown,
        fileId: unknown,
        choose: (name?: string) => Promise<string | undefined>,
    ) {
        const ctx = this.context(account);
        const id = mailId(raw);
        const item = this.loaded.require(id);
        const check = () => {
            ctx.check();
            if (this.loaded.require(id) !== item)
                throw new Error('Обновите письмо / Refresh message');
        };
        const release = this.limits.files.enter();
        try {
            return await handleMeetingFiles(
                {
                    check,
                    files: item.files,
                    choose,
                    download: (file) => ctx.backend.attachment(file, check),
                },
                action,
                fileId,
            );
        } finally {
            release();
        }
    }

    /** Also refuses a letter the window was never shown. */
    private isOwn(id: string) {
        const parentFolderId = this.loaded.known(id).target?.parent;
        return isOwnLetter({ parentFolderId }, this.foldersSeen.get('sentitems'));
    }

    async send(account: unknown, raw: unknown): Promise<MailSendResult> {
        const draft = parseMailDraft(raw);
        const ctx = this.context(account);
        const release = this.limits.sends.enter();
        try {
            const own = draft.kind !== 'new' && this.isOwn(draft.replyToId);
            const mail = await composeMail(ctx.backend, draft, own);
            ctx.check();
            const addressees = addresseeCount(mail);
            if (!this.limits.sent.allows(Date.now()))
                throw new Error('Слишком много писем / Too many messages');
            if (!this.limits.recipients.allows(Date.now(), addressees))
                throw new Error('Слишком много получателей / Too many recipients');
            if (!(await this.confirm(ctx, mail))) return { status: 'cancelled' };
            ctx.check();
            this.limits.sent.take(Date.now());
            this.limits.recipients.take(Date.now(), addressees);
            try {
                await ctx.backend.sendMail(mail, ctx.check);
            } catch (error) {
                if (mailFailure(error) === 'uncertain') return { status: 'uncertain' };
                throw error;
            }
            return { status: 'sent' };
        } finally {
            release();
        }
    }
}
