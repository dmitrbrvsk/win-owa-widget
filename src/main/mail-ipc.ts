import { BrowserWindow, type IpcMainInvokeEvent, type WebContents } from 'electron';

import { type MailEnvelope } from '../shared/mail';
import { type MailTarget, parseMailTarget } from '../shared/mail-target';
import { type AppSettings, IPC } from '../shared/types';

import { mailIdentity } from './mcp/account-identity';
import { chooseAttachmentPath } from './attachment-dialog';
import { type CalendarService } from './calendar-service';
import { turnOffAutoReply } from './mail-auto-reply';
import { confirmMail } from './mail-confirm';
import { createMailLimits } from './mail-limits';
import { createLinkOpener } from './mail-link';
import { assertDesktopMail } from './mail-service';
import { MailSession } from './mail-session';
import { type MailWatch } from './mail-watch';
import { guardUnsavedInput } from './unsaved-input';
import { createMailWindow } from './windows';

interface Dependencies {
    settings(): AppSettings;
    context(sender: WebContents): { calendar: CalendarService; check(): void; id?: string };
    bind(sender: WebContents, accountId?: string): void;
    label(id?: string): string;
    confirm(options: Electron.MessageBoxOptions, parent?: BrowserWindow): Promise<number>;
    popup(): BrowserWindow | undefined;
    watch(): MailWatch | undefined;
    findTime(sender: WebContents, mail: MailEnvelope): Promise<void>;
    openExternal(url: string): Promise<void>;
    handle<A extends unknown[]>(
        channel: string,
        fn: (e: IpcMainInvokeEvent, ...args: A) => unknown,
    ): void;
}
/** Mail has its own hardened window and an opt-in gate independent from calendar access. */
export function registerMail(deps: Dependencies) {
    let window: BrowserWindow | undefined;
    /** What the window was asked to show and has not taken yet. */
    let pending: MailTarget | undefined;
    const limits = createMailLimits();
    const sessions = new WeakMap<WebContents, MailSession>();
    const permitted = () => assertDesktopMail(deps.settings());
    const sessionFor = (sender: WebContents) => {
        permitted();
        if (!window || window.isDestroyed() || BrowserWindow.fromWebContents(sender) !== window)
            throw new Error('Откройте окно почты / Open the mail window');
        let session = sessions.get(sender);
        if (!session) {
            session = new MailSession(
                (account) => {
                    const ctx = deps.context(sender);
                    if (
                        typeof account !== 'string' ||
                        account !== ctx.calendar.participantGroupState().account
                    )
                        throw new Error('Аккаунт изменился / Account changed');
                    const check = () => {
                        permitted();
                        ctx.check();
                        if (
                            sender.isDestroyed() ||
                            !window ||
                            window.isDestroyed() ||
                            window.webContents !== sender
                        )
                            throw new Error('Окно почты закрыто / Mail window closed');
                    };
                    return {
                        key: `${account}|${ctx.calendar.accountRevision}`,
                        label: ctx.calendar.demo
                            ? 'DEMO'
                            : mailIdentity(ctx.calendar.settings.account, deps.label(ctx.id)),
                        backend: ctx.calendar.mail.desktop,
                        check,
                    };
                },
                (ctx, mail) =>
                    confirmMail(
                        mail,
                        deps.settings().language === 'en',
                        ctx.label,
                        () => ctx.check(),
                        async (page) => (await deps.confirm(page, window)) === 1,
                    ),
                limits,
            );
            sessions.set(sender, session);
        }
        return session;
    };
    const openLink = createLinkOpener({
        confirm: (page) => deps.confirm(page, window),
        open: (url) => deps.openExternal(url),
        check: permitted,
        en: () => deps.settings().language === 'en',
    });
    const found = ({ accountId, conversation }: MailTarget) =>
        !!conversation && !!deps.watch()?.has(accountId, conversation);
    function open(target?: MailTarget) {
        permitted();
        // What the check no longer sees is not asked for: the window opens on the inbox.
        if (target)
            pending = {
                accountId: target.accountId,
                conversation: found(target) ? target.conversation : undefined,
                compose: target.compose,
            };
        if (window && !window.isDestroyed()) {
            if (window.isMinimized()) window.restore();
            window.show();
            window.focus();
            if (target) window.webContents.send(IPC.mailTargeted);
            return;
        }
        const created = createMailWindow(deps.settings().theme);
        window = created;
        const contents = created.webContents;
        deps.bind(contents, target?.accountId);
        guardUnsavedInput(created);
        created.once('closed', () => {
            sessions.get(contents)?.invalidate();
            if (window === created) {
                window = undefined;
                pending = undefined;
            }
        });
    }
    deps.handle(IPC.openMail, (_e, raw) => {
        const target = parseMailTarget(raw);
        if (target?.conversation && !found(target))
            throw new Error('Письмо больше не в списке непрочитанных / Not in the unread list');
        open(target);
    });
    deps.handle(IPC.mailTarget, (e, account) => {
        const session = sessionFor(e.sender);
        if (!pending) return null;
        const { accountId, conversation, compose } = pending;
        if (accountId && accountId !== deps.context(e.sender).id) return { accountId };
        if (conversation) session.admit(account, conversation);
        pending = undefined;
        return { conversation, compose };
    });
    deps.handle(IPC.mailUnread, (e) => {
        permitted();
        if (BrowserWindow.fromWebContents(e.sender) !== deps.popup())
            throw new Error('Список писем доступен только окну у трея / Tray popup only');
        return deps.watch()?.items() ?? [];
    });
    /** The unread number and the tray list follow what was done in the window. */
    async function recheck<T>(sender: WebContents, done: Promise<T>) {
        const result = await done;
        void deps.watch()?.check(deps.context(sender).id);
        return result;
    }
    deps.handle(IPC.mailChange, (e, account, ids, action, folder) =>
        recheck(e.sender, sessionFor(e.sender).change(account, ids, action, folder)),
    );
    deps.handle(IPC.mailUndo, (e, account, token) =>
        recheck(e.sender, sessionFor(e.sender).undo(account, token)),
    );
    deps.handle(IPC.mailSeen, (e, account, ids) =>
        recheck(e.sender, sessionFor(e.sender).seen(account, ids)),
    );
    deps.handle(IPC.mailFolders, (e, account) => sessionFor(e.sender).folders(account));
    deps.handle(IPC.mailList, (e, account, ...page: [unknown, unknown, unknown, unknown]) =>
        sessionFor(e.sender).list(account, ...page),
    );
    deps.handle(IPC.mailThread, (e, account, id) => sessionFor(e.sender).thread(account, id));
    deps.handle(IPC.mailFiles, (e, account, id, action, file) => {
        const session = sessionFor(e.sender);
        const parent = window!;
        return session.files(account, id, action, file, (name) =>
            chooseAttachmentPath(parent, name),
        );
    });
    deps.handle(IPC.mailInbox, (e, account, offset) => sessionFor(e.sender).inbox(account, offset));
    deps.handle(IPC.mailMessage, (e, account, id) => sessionFor(e.sender).message(account, id));
    deps.handle(IPC.mailFindTime, (e, account, id) =>
        deps.findTime(e.sender, sessionFor(e.sender).envelope(account, id)),
    );
    deps.handle(IPC.mailOpenLink, (e, url) => {
        // Only the mail window has letters, so only it may ask.
        sessionFor(e.sender);
        return openLink(url);
    });
    deps.handle(IPC.mailAutoReply, (e, account) =>
        sessionFor(e.sender).mailbox(account, 'reads', (ctx) => ctx.backend.autoReply()),
    );
    deps.handle(IPC.mailAutoReplyOff, (e, account) =>
        sessionFor(e.sender).mailbox(account, 'changes', (ctx) =>
            turnOffAutoReply(ctx, deps.settings().language === 'en', (page) =>
                deps.confirm(page, window),
            ),
        ),
    );
    deps.handle(IPC.mailSend, (e, account, draft) => sessionFor(e.sender).send(account, draft));
    return {
        open,
        get window() {
            return window;
        },
        invalidate() {
            if (window && !window.isDestroyed()) {
                sessions.get(window.webContents)?.invalidate();
                // Not close(): an unsent draft must not keep mail on screen.
                window.destroy();
            }
        },
    };
}
