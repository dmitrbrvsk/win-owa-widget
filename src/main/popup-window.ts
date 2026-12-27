import { app, type BrowserWindow, clipboard, Menu } from 'electron';

import { meetingMenuItems } from '../shared/meeting-menu';
import { IPC } from '../shared/types';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { calendarEvents, calendarRevision, syncCalendars } from './calendar-context';
import { describeError, log } from './log';
import { SlidingWindow } from './meeting-gate';
import { afterRendererReady } from './renderer-ready';
import { guardUnsavedInput } from './unsaved-input';
import { createPopup, positionPopup } from './windows';

/** A menu that never reports closing must not keep the popup from ever hiding again. */
const MENU_GUARD_MS = 120_000;

export function ensurePopup(): BrowserWindow {
    if (appWindows.popup && !appWindows.popup.isDestroyed()) return appWindows.popup;
    appWindows.popup = createPopup(
        runtime.service.settings.popupSize,
        runtime.service.settings.theme,
    );
    // The idle release must not take typed text with it: the page holds the unload and the window stays.
    guardUnsavedInput(appWindows.popup, { shouldAsk: () => runtime.quitting });
    appWindows.popup.on('blur', () => {
        if (appWindows.popupDialogs || appWindows.popup?.webContents.isDevToolsOpened()) return;
        if (
            appWindows.meetingMenuOpenedAt &&
            Date.now() - appWindows.meetingMenuOpenedAt < MENU_GUARD_MS
        )
            return; // the menu has the focus, not another program
        hidePopup();
    });
    appWindows.popup.on('closed', () => {
        appWindows.popup = undefined;
    });
    return appWindows.popup;
}

/**
 * The popup is a whole browser process, about 60 MB. It is kept for a few minutes after it hides, so
 * opening it again in a burst of looks at the calendar is instant, and then released: the tray icon is
 * drawn by the main process and no longer needs it.
 */
// (A copy run from source may shorten the wait, to test the release; an installed build ignores it.)
const POPUP_IDLE_MS =
    !app.isPackaged && Number(process.env.OWA_POPUP_IDLE_MS) > 0
        ? Number(process.env.OWA_POPUP_IDLE_MS)
        : 3 * 60_000;

let popupIdleTimer: NodeJS.Timeout | undefined;

export function cancelPopupRelease() {
    if (popupIdleTimer) clearTimeout(popupIdleTimer);
    popupIdleTimer = undefined;
}

function schedulePopupRelease() {
    cancelPopupRelease();
    popupIdleTimer = setTimeout(() => {
        popupIdleTimer = undefined;
        if (
            !appWindows.popup ||
            appWindows.popup.isDestroyed() ||
            appWindows.popup.isVisible() ||
            appWindows.popup.webContents.isDevToolsOpened()
        )
            return;
        appWindows.popup.close();
    }, POPUP_IDLE_MS);
}

export function openPalette() {
    showPopup();
    if (!appWindows.popup || runtime.service.settings.privacyMode) return;
    const win = appWindows.popup;
    const revision = calendarRevision();
    afterRendererReady(win.webContents, () => {
        if (
            !win.isDestroyed() &&
            calendarRevision() === revision &&
            !runtime.service.settings.privacyMode
        )
            win.webContents.send(IPC.paletteRequested);
    });
}

export function hidePopup() {
    if (appWindows.popup?.isVisible()) {
        appWindows.popup.hide();
        appWindows.lastPopupHide = Date.now();
        schedulePopupRelease();
    }
}

export function showPopup() {
    const fresh = !appWindows.popup || appWindows.popup.isDestroyed();
    const win = ensurePopup();
    cancelPopupRelease();
    const reveal = () => {
        if (win.isDestroyed()) return;
        positionPopup(win, runtime.tray?.getBounds());
        win.show();
        win.focus();
        win.webContents.send(IPC.popupShown);
    };
    // A window that was released is built again: it appears once it has painted, not as an empty frame.
    if (fresh) win.once('ready-to-show', reveal);
    else reveal();
    void syncCalendars('popup');
}

/** Right-clicking is a human action: a page that asks faster than this is not a person with a mouse. */
const menuOpenings = new SlidingWindow(20, 60_000);

/**
 * Right-click on a meeting: a native menu with three ways to copy it. The page sends only the id;
 * the title, time and link come from the meeting the service holds, and the clipboard is written
 * here, so a page cannot put its own text on the clipboard through this menu.
 */
export function openMeetingMenu(win: BrowserWindow, eventId: string) {
    if (
        appWindows.meetingMenuOpenedAt &&
        Date.now() - appWindows.meetingMenuOpenedAt < MENU_GUARD_MS
    )
        return; // one menu at a time
    if (!menuOpenings.allows(Date.now())) return;
    menuOpenings.take(Date.now());
    const meeting = calendarEvents().find((e) => e.id === eventId);
    if (!meeting) return; // gone with the last sync
    const menu = Menu.buildFromTemplate(
        meetingMenuItems(meeting, uiLang()).map((item) => ({
            label: item.label,
            // The clipboard can be locked by another program for a moment; that is logged, without the text.
            click: () => {
                void clipboard
                    .writeText(item.text)
                    .catch((e) =>
                        log.warn(`copy from the meeting menu failed: ${describeError(e)}`),
                    );
            },
        })),
    );
    appWindows.meetingMenuOpenedAt = Date.now();
    menu.popup({
        window: win,
        callback: () => {
            // The guard stays up a moment longer: Windows hands the focus back (and may deliver a late blur)
            // just after the menu closes. If the menu was dismissed by a click on another program the popup
            // is not focused by then, and it hides as it would have on blur.
            setTimeout(() => {
                appWindows.meetingMenuOpenedAt = 0;
                if (
                    appWindows.popup &&
                    !appWindows.popup.isDestroyed() &&
                    appWindows.popup.isVisible() &&
                    !appWindows.popup.isFocused() &&
                    !appWindows.popup.webContents.isDevToolsOpened()
                )
                    hidePopup();
            }, 200);
        },
    });
}

export function togglePopup() {
    // A click on the tray first blurs (and hides) the popup; don't reopen it right away.
    if (Date.now() - appWindows.lastPopupHide < 250) return;
    if (appWindows.popup?.isVisible()) hidePopup();
    else showPopup();
}
