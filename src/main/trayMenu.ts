import { Menu } from 'electron';

import { displayTitle, joinCandidates, joinUrlForActions } from '../shared/events';
import { dict } from '../shared/i18n';
import { urlHost } from '../shared/meetingUrl';
import { oneLine } from '../shared/text';

import { openExternal, uiLang } from './appActions';
import { runtime } from './appRuntime';
import { calendarEvents, calendarRevision, syncCalendars } from './calendarContext';
import { openPalette, showPopup } from './popupWindow';
import { quickCopy } from './scheduling';
import {
    openAvailability,
    openCalendar,
    openCreateMeeting,
    openSettings,
    openStats,
} from './widgetWindows';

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
    const join = runtime.service.settings.privacyMode
        ? []
        : joinCandidates(calendarEvents(), new Date());
    runtime.tray.setContextMenu(
        Menu.buildFromTemplate([
            { label: 'Открыть', click: showPopup, ...runtime.hotkeys.hint('open') },
            {
                label: dict(uiLang()).hotkeyPalette,
                click: openPalette,
                ...runtime.hotkeys.hint('palette'),
            },
            { label: `${dict(uiLang()).calendarTitle}…`, click: () => openCalendar() },
            // A link to an unfamiliar site shows where it goes, as the buttons in the windows do.
            // The title is a stranger's text: one line, so it cannot run into the item's shortcut column or below it.
            ...join.map((e) => ({
                label: `Подключиться${e.platform === 'generic' ? ` (${urlHost(joinUrlForActions(e)) ?? '?'})` : ''}: ${oneLine(displayTitle(e), 40)}`,
                click: () => {
                    void openExternal(joinUrlForActions(e)!);
                },
                ...(join.length === 1 ? runtime.hotkeys.hint('join') : {}),
            })),
            {
                label: 'Создать встречу…',
                click: () => openCreateMeeting(),
                ...runtime.hotkeys.hint('create'),
            },
            {
                label: 'Обновить',
                click: () => {
                    void syncCalendars('manual');
                },
            },
            { label: 'Найти свободное время…', click: openAvailability },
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
            { label: 'Статистика встреч…', click: openStats },
            { type: 'separator' as const },
            {
                label: 'Режим приватности',
                type: 'checkbox' as const,
                checked: runtime.service.settings.privacyMode,
                click: () => runtime.service.setPrivacyMode(!runtime.service.settings.privacyMode),
            },
            { label: 'Настройки…', click: openSettings },
            { label: 'Выход', role: 'quit' as const },
        ]),
    );
}
