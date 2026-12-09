import { BrowserWindow, type IpcMainInvokeEvent, type WebContents } from 'electron';

import { type AppSettings, IPC } from '../shared/types';

import { type CalendarService } from './calendarService';
import { createMailLimits, MailSession } from './mailSession';
import { createMailWindow } from './windows';

interface Dependencies {
    settings(): AppSettings;
    context(sender: WebContents): { calendar: CalendarService; check(): void; id?: string };
    bind(sender: WebContents): void;
    label(id?: string): string;
    confirm(options: Electron.MessageBoxOptions, parent?: BrowserWindow): Promise<number>;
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
    const permitted = () => {
        const settings = deps.settings();
        if (!settings.mailEnabled || settings.privacyMode)
            throw new Error('Почта выключена или скрыта / Mail is disabled or private');
    };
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
                        label: deps.label(ctx.id),
                        backend: ctx.calendar.mail,
                        check,
                    };
                },
                async (ctx, mail) => {
                    const en = deps.settings().language === 'en';
                    return (
                        (await deps.confirm(
                            {
                                type: 'question',
                                title: 'OWA Widget',
                                message: en ? 'Send this email?' : 'Отправить письмо?',
                                detail: [
                                    ctx.label,
                                    '',
                                    en ? 'To:' : 'Кому:',
                                    ...mail.to,
                                    '',
                                    mail.subject,
                                    '',
                                    mail.body.slice(0, 2000),
                                    ...(mail.body.length > 2000 ? ['…'] : []),
                                ].join('\n'),
                                buttons: en ? ['Cancel', 'Send'] : ['Отмена', 'Отправить'],
                                defaultId: 0,
                                cancelId: 0,
                                noLink: true,
                            },
                            window,
                        )) === 1
                    );
                },
                limits,
            );
            sessions.set(sender, session);
        }
        return session;
    };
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
        created.once('closed', () => {
            sessions.get(contents)?.invalidate();
            if (window === created) window = undefined;
        });
    }
    deps.handle(IPC.openMail, () => open());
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
                window.close();
            }
        },
    };
}
