import { Menu } from 'electron';

import { displayTitle, joinCandidates, joinUrlForActions } from '../shared/events';
import { dict } from '../shared/i18n-common';
import { urlHost } from '../shared/meeting-url';
import { oneLine } from '../shared/text';

import { openExternal, uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { calendarEvents, calendarRevision, syncCalendars } from './calendar-context';
import { openPalette, showPopup } from './popup-window';
import { quickCopy } from './scheduling';
import {
    openAvailability,
    openCalendar,
    openCreateMeeting,
    openSettings,
    openStats,
} from './widget-windows';

function copyFreeTime() {
    const revision = calendarRevision();
    return quickCopy(
        runtime.service.settings,
        uiLang() === 'ru',
        () => !runtime.service.settings.privacyMode && revision === calendarRevision(),
        (request) =>
            runtime.accounts
                ? runtime.accounts.availability(runtime.accounts.primary, request)
                : runtime.service.availability(request),
    );
}

export function updateTrayMenu() {
    if (!runtime.tray) return;
    const t = dict(uiLang());
    const join = runtime.service.settings.privacyMode
        ? []
        : joinCandidates(calendarEvents(), new Date());
    runtime.tray.setContextMenu(
        Menu.buildFromTemplate([
            {
                label: uiLang() === 'ru' ? 'Открыть' : 'Open',
                click: showPopup,
                ...runtime.hotkeys.hint('open'),
            },
            {
                label: t.hotkeyPalette,
                click: openPalette,
                ...runtime.hotkeys.hint('palette'),
            },
            { label: `${t.calendarTitle}…`, click: () => openCalendar() },
            // A link to an unfamiliar site shows where it goes, as the buttons in the windows do.
            // The title is a stranger's text: one line, so it cannot run into the item's shortcut column or below it.
            ...join.map((e) => ({
                label: `${t.join}${e.platform === 'generic' ? ` (${urlHost(joinUrlForActions(e)) ?? '?'})` : ''}: ${oneLine(displayTitle(e), 40)}`,
                click: () => {
                    void openExternal(joinUrlForActions(e)!);
                },
                ...(join.length === 1 ? runtime.hotkeys.hint('join') : {}),
            })),
            {
                label: `${t.createMeeting}…`,
                click: () => openCreateMeeting(),
                ...runtime.hotkeys.hint('create'),
            },
            {
                label: t.refresh,
                click: () => {
                    void syncCalendars('manual');
                },
            },
            { label: `${t.findTime}…`, click: openAvailability },
            {
                label:
                    uiLang() === 'ru'
                        ? 'Скопировать окна на сегодня и завтра'
                        : 'Copy availability for today and tomorrow',
                enabled: !runtime.service.settings.privacyMode,
                click: () => {
                    void copyFreeTime();
                },
            },
            { label: `${t.statsTitle}…`, click: openStats },
            { type: 'separator' as const },
            {
                label: t.privacyTitle,
                type: 'checkbox' as const,
                checked: runtime.service.settings.privacyMode,
                click: () => runtime.service.setPrivacyMode(!runtime.service.settings.privacyMode),
            },
            { label: `${t.settings}…`, click: openSettings },
            { label: t.quit, role: 'quit' as const },
        ]),
    );
}
