import { Menu } from 'electron';

import { displayTitle, joinCandidates, joinUrlForActions } from '../shared/events';
import { dict } from '../shared/i18n';
import { urlHost } from '../shared/meetingUrl';
import { oneLine } from '../shared/text';

import { openExternal, uiLang } from './appActions';
import { runtime } from './appRuntime';
import { appWindows } from './appWindows';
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

const LABELS = {
    ru: {
        open: 'Открыть',
        join: 'Подключиться',
        create: 'Создать встречу…',
        refresh: 'Обновить',
        findTime: 'Найти свободное время…',
        copyFree: 'Скопировать окна на сегодня и завтра',
        stats: 'Статистика встреч…',
        mail: 'Почта…',
        privacy: 'Режим приватности',
        settings: 'Настройки…',
        quit: 'Выход',
    },
    en: {
        open: 'Open',
        join: 'Join',
        create: 'New meeting…',
        refresh: 'Refresh',
        findTime: 'Find free time…',
        copyFree: 'Copy availability for today and tomorrow',
        stats: 'Meeting statistics…',
        mail: 'Mail…',
        privacy: 'Privacy mode',
        settings: 'Settings…',
        quit: 'Quit',
    },
} as const;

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
    const text = LABELS[uiLang()];
    const join = runtime.service.settings.privacyMode
        ? []
        : joinCandidates(calendarEvents(), new Date());
    runtime.tray.setContextMenu(
        Menu.buildFromTemplate([
            { label: text.open, click: showPopup, ...runtime.hotkeys.hint('open') },
            {
                label: dict(uiLang()).hotkeyPalette,
                click: openPalette,
                ...runtime.hotkeys.hint('palette'),
            },
            { label: `${dict(uiLang()).calendarTitle}…`, click: () => openCalendar() },
            // A link to an unfamiliar site shows where it goes, as the buttons in the windows do.
            // The title is a stranger's text: one line, so it cannot run into the item's shortcut column or below it.
            ...join.map((e) => ({
                label: `${text.join}${e.platform === 'generic' ? ` (${urlHost(joinUrlForActions(e)) ?? '?'})` : ''}: ${oneLine(displayTitle(e), 40)}`,
                click: () => {
                    void openExternal(joinUrlForActions(e)!);
                },
                ...(join.length === 1 ? runtime.hotkeys.hint('join') : {}),
            })),
            {
                label: text.create,
                click: () => openCreateMeeting(),
                ...runtime.hotkeys.hint('create'),
            },
            {
                label: text.refresh,
                click: () => {
                    void syncCalendars('manual');
                },
            },
            { label: text.findTime, click: openAvailability },
            {
                label: text.copyFree,
                enabled: !runtime.service.settings.privacyMode,
                click: () => {
                    void copyFreeTime();
                },
            },
            { label: text.stats, click: openStats },
            ...(runtime.service.settings.mailEnabled && !runtime.service.settings.privacyMode
                ? [{ label: text.mail, click: () => appWindows.mail?.open() }]
                : []),
            { type: 'separator' as const },
            {
                label: text.privacy,
                type: 'checkbox' as const,
                checked: runtime.service.settings.privacyMode,
                click: () => runtime.service.setPrivacyMode(!runtime.service.settings.privacyMode),
            },
            { label: text.settings, click: openSettings },
            { label: text.quit, role: 'quit' as const },
        ]),
    );
}
