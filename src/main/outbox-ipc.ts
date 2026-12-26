import { net } from 'electron';

import { accountOwner } from '../shared/account-owner';
import { canWarnOrganizer } from '../shared/call-alerts';
import { type Delivery, dueTime, type Letter, parseLetter } from '../shared/outbox';
import { oneLine } from '../shared/text';
import { type CalendarEvent, IPC } from '../shared/types';

import { mailDialogs } from './mcp/mail-confirm';
import { notSubmitted } from './mcp/mail-errors';
import { OwaError } from './owa/errors';
import { MailSendRejected } from './owa/mail-send-soap';
import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { calendarEvents, eventTarget } from './calendar-context';
import { type CalendarService } from './calendar-service';
import { handle } from './ipc-handlers';
import { RequestGate } from './limits';
import { askNative } from './meeting-dialogs';
import { NotSent } from './not-sent';
import { Outbox } from './outbox';
import { openOutbox } from './outbox-storage';
import { showToast } from './toasts';

const boxes = new Map<string, { owner: string; box: Outbox }>();
const approvals = new RequestGate(1, 20, 3_600_000);
const pending = new Set<string>();
const ru = () => uiLang() === 'ru';

function account(id: string) {
    if (runtime.service.demo && id === 'demo') return runtime.service;
    if (!runtime.accounts?.has(id)) throw new Error('Account unavailable');
    return runtime.accounts.calendar(id);
}

function available() {
    if (runtime.quitting || runtime.service.settings.privacyMode)
        throw new NotSent('Mail unavailable');
}

function boxFor(id: string) {
    const calendar = account(id);
    if (runtime.accounts?.profile(id).conferenceCleanupPending)
        throw new NotSent('Account cleanup pending');
    const owner = accountOwner(calendar.settings.account);
    const cached = boxes.get(id);
    if (cached?.owner === owner) return cached.box;
    const check = () => {
        if (account(id) !== calendar || accountOwner(calendar.settings.account) !== owner)
            throw new NotSent('Account changed');
    };
    const box = calendar.demo ? new Outbox([], () => {}) : openOutbox(id, owner, check);
    boxes.set(id, { owner, box });
    return box;
}

async function confirm(calendar: CalendarService, letter: Letter, when: string, check: () => void) {
    const release = approvals.enter();
    try {
        const { serverUrl, username, useWindowsAuth } = calendar.settings.account;
        const identity = calendar.demo
            ? 'DEMO'
            : [useWindowsAuth ? 'Windows SSO' : username, serverUrl].join(' · ');
        for (const page of mailDialogs({ ...letter, kind: 'new' }, !ru(), identity)) {
            check();
            // eslint-disable-next-line no-await-in-loop -- All pages must be reviewed in order.
            const response = await askNative({ ...page, message: `${page.message}\n${when}` });
            check();
            if (response !== 1) return false;
        }
        return true;
    } finally {
        release();
    }
}

/** Asked only about requests that certainly never reached the mailbox. */
function temporary(error: unknown) {
    return (
        error instanceof OwaError &&
        !(error instanceof MailSendRejected) &&
        (error.kind === 'network' ||
            error.status === 429 ||
            error.status === 503 ||
            error.retryAt !== undefined)
    );
}

async function deliver(calendar: CalendarService, letter: Letter, guard: () => void) {
    guard();
    if (calendar.demo) return;
    try {
        await calendar.withMail((mail) => mail.send({ ...letter, kind: 'new' }), guard);
    } catch (error) {
        if (error instanceof NotSent) throw error;
        if (error instanceof MailSendRejected || notSubmitted(error))
            throw new NotSent(
                ru() ? 'Письмо не отправлено' : 'Message not sent',
                temporary(error) ? 'offline' : undefined,
            );
        throw new Error(
            ru()
                ? 'Отправка не подтверждена. Проверьте отправленные письма.'
                : 'Send unconfirmed. Check Sent Items.',
            { cause: error },
        );
    }
}

export async function warnOrganizer(id: string, minutes: number) {
    const event = calendarEvents().find((e) => e.id === id);
    if (!event || ![5, 10, 15].includes(minutes)) throw new Error('Invalid meeting');
    return lateNotice(event, minutes, false);
}

// Only the native notification button in the main process can approve the fixed 5-minute notice.
// IPC callers cannot supply an event, a recipient or an approval flag.
export function warnFromToast(advertised: CalendarEvent) {
    return lateNotice(advertised, 5, true);
}

async function lateNotice(event: CalendarEvent, minutes: number, approved: boolean) {
    const { id } = event;
    available();
    if (!canWarnOrganizer(event, Date.now())) throw new NotSent('Invalid meeting');
    const { calendar } = eventTarget(id);
    const revision = calendar.accountRevision;
    const check = () => {
        available();
        const current = calendarEvents().find((e) => e.id === id);
        if (
            current?.start !== event.start ||
            current.organizerEmail !== event.organizerEmail ||
            current.title !== event.title ||
            !canWarnOrganizer(current, Date.now()) ||
            calendar.accountRevision !== revision ||
            eventTarget(id).calendar !== calendar
        )
            throw new NotSent('Meeting changed');
    };
    check();
    const letter = parseLetter({
        to: [event.organizerEmail],
        cc: [],
        subject: oneLine((ru() ? 'Опоздаю · ' : 'Running late · ') + event.title, 255),
        body: ru()
            ? `Я опоздаю на ${minutes} минут. Начинайте без меня.`
            : `I'll be ${minutes} minutes late. Please start without me.`,
    });
    if (pending.has(id)) throw new Error('Message in progress');
    pending.add(id);
    try {
        if (
            !approved &&
            !(await confirm(
                calendar,
                letter,
                ru() ? 'Сейчас · статус участия не изменится' : 'Now · RSVP unchanged',
                check,
            ))
        )
            return false;
        await deliver(calendar, letter, check);
        return true;
    } finally {
        pending.delete(id);
    }
}

async function sendDue(id: string) {
    const calendar = account(id);
    const box = boxFor(id);
    if (!box.hasDue()) return;
    if (!calendar.demo && (!net.isOnline() || calendar.sync.phase !== 'ok')) return;
    const revision = calendar.accountRevision;
    const result = await box.dispatch((letter) =>
        deliver(calendar, letter, () => {
            if (calendar !== account(id) || calendar.accountRevision !== revision)
                throw new NotSent('Account changed');
            if (runtime.quitting || runtime.service.settings.privacyMode)
                throw new NotSent('Delivery paused', 'paused');
        }),
    );
    if (!result || runtime.service.settings.privacyMode) return;
    const sent = ru() ? 'Письмо отправлено' : 'Email sent';
    const problem = ru() ? 'Проверьте исходящие письма' : 'Check your outbox';
    const title = result === 'sent' ? sent : problem;
    showToast(
        { title: calendar.demo ? `DEMO · ${title}` : title, body: '', buttons: [] },
        {},
        { accountId: id, silent: true },
    );
}

function tick() {
    if (runtime.quitting || runtime.service.settings.privacyMode) return;
    const ids = runtime.accounts?.summaries().map((a) => a.id) ?? ['demo'];
    for (const id of ids)
        void sendDue(id).catch(() => {
            // Never log a letter, recipient or account path. Storage errors are visible on opening the outbox.
        });
}

export function registerOutbox() {
    function access(sender: Electron.WebContents, id: string) {
        available();
        if (sender !== appWindows.calendarWin?.webContents) throw new Error('Open the calendar');
        return boxFor(id);
    }
    handle(IPC.listLetters, (e, id: string) => access(e.sender, id).list());
    handle(IPC.cancelLetter, (e, id: string, key: string) => access(e.sender, id).cancel(key));
    handle(IPC.queueLetter, async (e, id: string, raw: Delivery) => {
        // The popup can only queue a single immediate message to a saved favorite.
        // Listing and cancelling queued messages remain calendar-only.
        const outgoing = () => {
            if (e.sender !== appWindows.popup?.webContents) return access(e.sender, id);
            available();
            const owner = accountOwner(account(id).settings.account);
            const { to, cc } = parseLetter(raw);
            if (
                id !== (runtime.accounts?.primaryId ?? 'demo') ||
                raw.at !== undefined ||
                cc.length ||
                to.length !== 1 ||
                !runtime.extras.preferences(owner).colleagues?.some((p) => p.email === to[0])
            )
                throw new Error('Favorite unavailable');
            return boxFor(id);
        };
        const box = outgoing();
        const calendar = account(id);
        const revision = calendar.accountRevision;
        const guard = () => {
            if (
                outgoing() !== box ||
                account(id) !== calendar ||
                revision !== calendar.accountRevision
            )
                throw new Error('Account changed');
        };
        const letter = parseLetter(raw);
        const input = { ...letter, undo: raw.undo, at: raw.at };
        const due = dueTime(input, Date.now());
        const when = input.at
            ? new Date(due).toLocaleString(uiLang())
            : (ru() ? 'Через ' : 'In ') + input.undo + (ru() ? ' сек.' : ' sec.');
        const note = ru()
            ? 'Отправка из виджета при наличии связи.'
            : 'The widget sends when connected.';
        if (!(await confirm(calendar, letter, `${when} · ${note}`, guard))) return null;
        guard();
        return box.enqueue(input);
    });
    handle(IPC.warnOrganizer, (_e, id: string, minutes: number) => warnOrganizer(id, minutes));
    runtime.accounts?.on('removed', (id: string) => boxes.delete(id));
    runtime.accounts?.on('ownerChanged', (id: string) => boxes.delete(id));
    setInterval(tick, 1000);
}
