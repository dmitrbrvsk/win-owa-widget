import { BrowserWindow, clipboard, dialog } from 'electron';
import { setTimeout as delay } from 'node:timers/promises';

import { agendaText } from '../shared/agenda';
import { linksInText, safeUrl } from '../shared/meeting-url';
import { IPC } from '../shared/types';
import { parseClipboardText, parseId, parseRsvpAction, parseUrlArg } from '../shared/validate';

import { openExternal } from './app-actions';
import { runtime } from './app-runtime';
import { allowLink, openableLinks, snapshot } from './app-snapshot';
import { appWindows, withWindowDialog } from './app-windows';
import { eventTarget, syncCalendars } from './calendar-context';
import { demoAttachments } from './demo';
import { handle } from './ipc-handlers';
import { RequestGate } from './limits';
import { log } from './log';
import { handleMeetingFiles } from './meeting-files';
import { hidePopup, openMeetingMenu } from './popup-window';

/** Optional: a slow answer about the own address must not hold the card back. */
const OWN_ADDRESS_WAIT_MS = 1500;

export function registerCalendarIpc() {
    handle(IPC.getSnapshot, (e) => snapshot(e.sender));
    handle(IPC.syncNow, () => syncCalendars('manual'));
    handle(IPC.getDetails, async (_e, id) => {
        if (runtime.service.settings.privacyMode) return { attendees: [] };
        const target = eventTarget(id);
        const revision = target.calendar.accountRevision;
        const [details, self] = await Promise.all([
            target.calendar.details(target.id),
            Promise.race([target.calendar.ownAddress(), delay(OWN_ADDRESS_WAIT_MS, undefined)]),
        ]);
        if (revision !== target.calendar.accountRevision)
            throw new Error('Аккаунт изменился: откройте карточку заново');
        if (runtime.service.settings.privacyMode) return { attendees: [] };
        // The description is served to the window, which makes its links clickable: the same links, and
        // only those, may be opened afterwards.
        if (details?.bodyText) for (const u of linksInText(details.bodyText)) allowLink(u);
        if (details?.agenda) for (const u of linksInText(agendaText(details.agenda))) allowLink(u);
        return self ? { ...details, self } : details;
    });
    const fileGate = new RequestGate(1, 30, 60_000);
    handle(IPC.meetingFiles, async (e, raw, action, fileId) => {
        const parent = BrowserWindow.fromWebContents(e.sender);
        if (!parent || (parent !== appWindows.calendarWin && parent !== appWindows.popup))
            throw new Error('Недоступно в этом окне');
        const { calendar, id } = eventTarget(raw);
        const revision = calendar.accountRevision;
        const key = calendar.events.find((event) => event.id === id)?.changeKey;
        const check = () => {
            if (
                parent.isDestroyed() ||
                runtime.service.settings.privacyMode ||
                calendar.accountRevision !== revision ||
                eventTarget(raw).calendar !== calendar ||
                calendar.events.every((event) => event.id !== id || event.changeKey !== key)
            )
                throw new Error('Откройте встречу заново');
        };
        check();
        const release = fileGate.enter();
        try {
            const details = await calendar.details(id);
            return await handleMeetingFiles(
                {
                    check,
                    files: details.attachments ?? [],
                    download: (attachment) =>
                        calendar.demo
                            ? Promise.resolve(
                                  Buffer.from(
                                      demoAttachments.find((f) => f.id === attachment)!.text,
                                  ),
                              )
                            : calendar.withMail((mail) => mail.attachment(attachment), check),
                    choose: (name) =>
                        withWindowDialog(parent, async () => {
                            if (name) {
                                const result = await dialog.showSaveDialog(parent, {
                                    defaultPath: name,
                                });
                                return result.canceled ? undefined : result.filePath;
                            }
                            const result = await dialog.showOpenDialog(parent, {
                                properties: ['openDirectory', 'createDirectory'],
                            });
                            return result.canceled ? undefined : result.filePaths[0];
                        }),
                },
                action,
                fileId,
            );
        } finally {
            release();
        }
    });
    handle(IPC.getAttendeesForSearch, async (_e, raw) => {
        if (runtime.service.settings.privacyMode) return [];
        const { calendar, id } = eventTarget(raw);
        const revision = calendar.accountRevision;
        const attendees = await calendar.attendeesForSearch(id);
        if (revision !== calendar.accountRevision)
            throw new Error('Аккаунт изменился. Повторите поиск.');
        return runtime.service.settings.privacyMode ? [] : attendees;
    });
    handle(IPC.respond, (_e, raw, action, options?: unknown) => {
        const { calendar, id } = eventTarget(raw);
        if (options === undefined) return calendar.respond(id, parseRsvpAction(action));
        if (
            !options ||
            typeof options !== 'object' ||
            !('series' in options) ||
            typeof options.series !== 'boolean' ||
            !('notify' in options) ||
            typeof options.notify !== 'boolean'
        )
            throw new Error('Проверьте параметры ответа');
        return calendar.respond(id, parseRsvpAction(action), undefined, {
            series: options.series,
            notify: options.notify,
        });
    });
    handle(IPC.openUrl, async (_e, url) => {
        const arg = parseUrlArg(url);
        const safe = arg ? safeUrl(arg) : null;
        if (safe && openableLinks.has(safe)) await openExternal(safe);
        else if (arg) log.warn('openUrl: refused a link the app did not hand to the window');
        hidePopup();
    });
    handle(IPC.copyText, (_e, text) => clipboard.writeText(parseClipboardText(text)));
    handle(IPC.meetingMenu, (e, id) => {
        if (runtime.service.settings.privacyMode) return;
        const eventId = parseId(id);
        const win = BrowserWindow.fromWebContents(e.sender);
        if (win && (win === appWindows.popup || win === appWindows.calendarWin))
            openMeetingMenu(win, eventId);
    });
}
