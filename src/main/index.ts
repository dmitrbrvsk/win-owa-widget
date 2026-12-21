import { app, dialog, Menu, nativeTheme, powerMonitor, Tray } from 'electron';
import { rmSync } from 'node:fs';

import { displayTitle } from '../shared/events';
import { profileAllows } from '../shared/meetingExtras';
import { oneLine } from '../shared/text';

import { createAppMcp } from './mcp/appMcp';
import { openExternal, uiLang } from './appActions';
import { DEMO, VERSION } from './appEnvironment';
import { showReminder } from './appReminders';
import { runtime, type UpdateDemo } from './appRuntime';
import { appWindows } from './appWindows';
import { AttendanceChecks } from './attendanceChecks';
import { broadcast } from './broadcast';
import {
    calendarEvents,
    calendarFor,
    decoratedEvents,
    eventOwner,
    eventTarget,
    initializeCalendarRuntime,
    syncCalendars,
} from './calendarContext';
import { openMeeting } from './eventNotifications';
import { HotkeyController, hotkeyJoinUrl } from './hotkeys';
import { connectCalendar } from './lifecycle';
import { log } from './log';
import { askNative } from './meetingDialogs';
import { refreshMini } from './miniWindow';
import { hidePopup, openPalette, showPopup, togglePopup } from './popupWindow';
import { registerIpc } from './registerIpc';
import {
    previousReminderDecisions,
    recordedReminders,
    recordReminders,
    reminderMinutesForEvents,
    reminderStorageOwner,
} from './reminderDecisions';
import { ReminderScheduler } from './reminders';
import { loadReminderState, saveReminderState } from './reminderStorage';
import { installRendererProtocol } from './rendererProtocol';
import { hardenSession, hardenWebContents } from './security';
import { acquireSingleInstance, instanceFile } from './singleInstance';
import { smoke } from './smoke';
import { isFirstRun } from './store';
import { showToast, toastsSupported } from './toasts';
import { currentTooltip, placeholderIcon, trayPulse } from './trayIcon';
import { updateTrayMenu } from './trayMenu';
import {
    openAvailability,
    openCalendar,
    openCreateMeeting,
    openSettings,
    openSettingsForSetup,
    openStats,
    openWelcome,
} from './widgetWindows';

export function configureUpdateDemo(demo: UpdateDemo) {
    if (!DEMO || app.isReady()) throw new Error('Expected an unpackaged demo before app.ready');
    runtime.updateDemo = demo;
}

// System-wide key combinations (see hotkeys.ts); their handlers are the functions declared below.
runtime.hotkeys = new HotkeyController(
    {
        join: () => {
            const url = hotkeyJoinUrl(calendarEvents(), runtime.service.settings.privacyMode);
            if (url) void openExternal(url);
            else showPopup();
        },
        open: () => (appWindows.popup?.isVisible() ? hidePopup() : showPopup()),
        create: () => openCreateMeeting(),
        palette: () => openPalette(),
    },
    () => broadcast(),
);

// ---------- Lifecycle ----------

app.on('second-instance', (_e, _argv, _cwd, data) => {
    // Whatever a second launch sends is only a hint: read as plain values, never trusted for more.
    const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const other = {
        version: typeof d.version === 'string' ? d.version.slice(0, 32) : undefined,
        attempt: typeof d.attempt === 'number' ? d.attempt : 0,
    };
    if (other.version && other.version !== VERSION) {
        // A different build wants to take over: let it, instead of making the person hunt for the tray icon.
        log.info(`another build (${other.version}) is starting; this instance (${VERSION}) quits`);
        app.quit();
        return;
    }
    if (!other.attempt) showPopup();
});

app.on('window-all-closed', () => {
    /* keep running in the tray */
});

app.on('before-quit', () => {
    runtime.quitting = true;
});

app.on('will-quit', () => {
    trayPulse.stop();
    runtime.hotkeys.stop();
    runtime.appUpdates?.stop();
    runtime.reminders?.stop();
    (runtime.accounts ?? runtime.service)?.stop();
    rmSync(instanceFile(), { force: true });
});

app.on('web-contents-created', (_e, contents) => hardenWebContents(contents));

void app.whenReady().then(async () => {
    const lock = await acquireSingleInstance();
    if (lock === 'same') {
        app.exit(0); // the running copy has shown its popup
        return;
    }
    if (lock === 'busy') {
        dialog.showMessageBoxSync({
            type: 'info',
            title: 'OWA Widget',
            message: 'OWA Widget уже запущен',
            detail:
                'Работающая копия не ответила на просьбу завершиться (так бывает с версиями до 0.1.6). ' +
                'Закройте её: иконка в области уведомлений (возможно, под стрелкой «^») → правая кнопка → «Выход», ' +
                'или завершите «OWA Widget.exe» в диспетчере задач. Затем запустите приложение снова.',
            buttons: ['Понятно'],
            noLink: true,
        });
        app.exit(0);
        return;
    }
    log.info(
        `start: OWA Widget ${VERSION}, electron ${process.versions.electron}, ${process.platform} ${process.arch}, packaged=${app.isPackaged}${DEMO ? ', demo' : ''}`,
    );
    Menu.setApplicationMenu(null); // no default menu: no Reload/DevTools accelerators in any window
    installRendererProtocol();
    hardenSession();
    const firstRun = isFirstRun();
    const lifecycle = initializeCalendarRuntime();
    nativeTheme.themeSource = runtime.service.settings.theme;

    registerIpc();

    runtime.tray = new Tray(placeholderIcon());
    runtime.tray.setToolTip('OWA Widget');
    runtime.tray.on('click', togglePopup);
    updateTrayMenu();

    connectCalendar(lifecycle);
    lifecycle.start();
    refreshMini();
    runtime.appUpdates.notifications.start();
    runtime.hotkeys.apply(runtime.service.settings.hotkeys);
    runtime.mcp = await createAppMcp(
        runtime.service,
        async (options) => (await askNative(options, appWindows.settingsWin ?? undefined)) === 1,
        () => uiLang() === 'en',
        runtime.accounts,
    );

    runtime.reminders = new ReminderScheduler(
        decoratedEvents,
        reminderMinutesForEvents,
        showReminder,
        {
            missed: (events) => recordReminders(events, 'missed'),
            recorded: recordedReminders,
            previousDecision: previousReminderDecisions(),
            persistence: DEMO
                ? undefined
                : {
                      load: () => loadReminderState(reminderStorageOwner()),
                      save: (state) => saveReminderState(reminderStorageOwner(), state),
                  },
        },
    );
    runtime.reminders.start();
    const attendance = new AttendanceChecks();
    setInterval(() => {
        void attendance.tick({
            events: calendarEvents,
            ru: () => uiLang() === 'ru',
            critical: (event) => {
                if (
                    runtime.service.settings.privacyMode ||
                    runtime.service.settings.reminderMinutes < 0 ||
                    !toastsSupported()
                )
                    return;
                const owner = eventOwner(event);
                const stored = runtime.extras.get(
                    owner,
                    runtime.accounts?.sourceId(event.id) ?? event.id,
                );
                return profileAllows(
                    { ...event, important: stored.important },
                    runtime.extras.preferences(owner),
                )
                    ? stored.trackReplies
                    : undefined;
            },
            details: (event) => {
                const target = eventTarget(event.id);
                return target.calendar.details(target.id);
            },
            notify: (event, body) => {
                const open = () => {
                    if (!runtime.service.settings.privacyMode) openMeeting(event.id);
                };
                showToast(
                    {
                        title: oneLine(displayTitle(event), 90),
                        body,
                        buttons: [
                            {
                                id: 'open',
                                text: uiLang() === 'ru' ? 'Открыть встречу' : 'View meeting',
                            },
                        ],
                    },
                    { onAction: open, onClick: open },
                    { accountId: event.accountId },
                );
            },
        });
    }, 30_000);

    powerMonitor.on('resume', () => {
        runtime.reminders.tick();
        setTimeout(() => {
            void syncCalendars('auto').then(() => runtime.reminders.tick());
            void runtime.appUpdates.notifications.tick();
        }, 5000);
    });
    powerMonitor.on('unlock-screen', () => {
        void syncCalendars('auto');
    });

    // Smoke test for CI / local checks: render the popup through the real preload bridge, save a PNG, exit.
    if (!app.isPackaged && process.env.OWA_SMOKE_SHOT) {
        const out = process.env.OWA_SMOKE_SHOT;
        setTimeout(() => {
            void smoke(out, {
                showPopup,
                openSettings,
                openCreateMeeting,
                openAvailability,
                openStats,
                openCalendar,
                service: runtime.service,
                popup: () => appWindows.popup,
                settingsWin: () => appWindows.settingsWin,
                createWin: () => appWindows.createWin,
                availabilityWin: () => appWindows.availabilityWin,
                statsWin: () => appWindows.statsWin,
                calendarWin: () => appWindows.calendarWin,
                lastTooltip: currentTooltip,
            });
        }, 1500);
        return;
    }

    // First launch: show the prefilled server address so the person can confirm or change it, and say
    // where the app lives, because Windows 11 hides new tray icons behind the "^" overflow button.
    const setupNeeded = (firstRun || !calendarFor().settings.account.serverUrl) && !DEMO;
    // The very first launch starts with the welcome tour; its last step opens the settings. Someone
    // who skips it lands in the settings all the same, because without a server there is nothing to show.
    // Only a genuinely first launch: an update must not greet people who have been using the app for weeks.
    if (firstRun && !runtime.service.settings.welcomeDone && !DEMO) openWelcome(true);
    else if (setupNeeded) openSettingsForSetup();
    else if (!process.argv.includes('--hidden')) {
        // A launch the person started themselves (not the one at sign-in) opens the widget.
        showPopup();
    }
    if (firstRun && process.platform === 'win32') {
        runtime.tray.displayBalloon({
            iconType: 'info',
            title: 'OWA Widget работает',
            content:
                'Приложение живёт в области уведомлений (иконка может быть под стрелкой «^»). Закрытие окна его не завершает: «Выход» — в меню иконки или в настройках.',
        });
    } else if (!process.argv.includes('--hidden') && !app.isPackaged) showPopup();
});
