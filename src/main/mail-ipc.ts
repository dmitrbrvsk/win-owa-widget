import { BrowserWindow, type IpcMainInvokeEvent, type WebContents } from 'electron';

import { type AppSettings, IPC } from '../shared/types';

import { mailIdentity } from './mcp/account-identity';
import { chooseAttachmentPath } from './attachment-dialog';
import { type CalendarService } from './calendar-service';
import { confirmMail } from './mail-confirm';
import { createMailLimits } from './mail-limits';
import { assertDesktopMail } from './mail-service';
import { MailSession } from './mail-session';
import { createMailWindow } from './windows';

interface Dependencies {
    settings(): AppSettings;
    context(sender: WebContents): { calendar: CalendarService; check(): void; id?: string };
    bind(sender: WebContents): void;
    label(id?: string): string;
    confirm(options: Electron.MessageBoxOptions, parent?: BrowserWindow): Promise<number>;
    /** A kept window has stopped a quit, if one was under way. Returns how to go on with it. */
    holdClosing(): () => void;
    handle<A extends unknown[]>(
        channel: string,
        fn: (e: IpcMainInvokeEvent, ...args: A) => unknown,
    ): void;
}
/** Mail has its own hardened window and an opt-in gate independent from calendar access. */
export function registerMail(deps: Dependencies) {
    let window: BrowserWindow | undefined;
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
    /**
     * The page holds an unsent draft, so it has stayed. Asking afterwards, instead of holding the
     * main process in a dialog, keeps reminders, sync and privacy mode working meanwhile.
     */
    async function askToDiscard(parent: BrowserWindow) {
        const resume = deps.holdClosing();
        const en = deps.settings().language === 'en';
        const response = await deps.confirm(
            {
                type: 'question',
                message: en ? 'Discard the unsent draft?' : 'Удалить неотправленный черновик?',
                buttons: en ? ['Keep editing', 'Discard'] : ['Вернуться', 'Удалить'],
                defaultId: 0,
                cancelId: 0,
            },
            parent,
        );
        if (response !== 1 || parent.isDestroyed()) return;
        parent.destroy();
        resume();
    }
    function open() {
        permitted();
        if (window && !window.isDestroyed()) {
            if (window.isMinimized()) window.restore();
            window.show();
            window.focus();
            return;
        }
        const created = createMailWindow(deps.settings().theme);
        window = created;
        const contents = created.webContents;
        deps.bind(contents);
        contents.on('will-prevent-unload', () => {
            // With another confirmation open the window simply stays.
            void askToDiscard(created).catch(() => {});
        });
        created.once('closed', () => {
            sessions.get(contents)?.invalidate();
            if (window === created) window = undefined;
        });
    }
    deps.handle(IPC.openMail, () => open());
    deps.handle(IPC.mailChange, (e, account, ids, action, folder) =>
        sessionFor(e.sender).change(account, ids, action, folder),
    );
    deps.handle(IPC.mailUndo, (e, account, token) => sessionFor(e.sender).undo(account, token));
    deps.handle(IPC.mailSeen, (e, account, ids) => sessionFor(e.sender).seen(account, ids));
    deps.handle(IPC.mailFolders, (e, account) => sessionFor(e.sender).folders(account));
    deps.handle(IPC.mailList, (e, account, folder, query, cursor) =>
        sessionFor(e.sender).list(account, folder, query, cursor),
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
