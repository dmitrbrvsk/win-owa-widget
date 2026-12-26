import { app, BrowserWindow } from 'electron';

import { supportReport } from '../shared/diagnostics';
import { IPC } from '../shared/types';

import { accountSettings } from './account-ipc';
import { confirmAccountRecovery } from './account-recovery';
import { uiLang } from './app-actions';
import { DEMO } from './app-environment';
import { dropAccountNotifications } from './app-reminders';
import { runtime } from './app-runtime';
import { visibleEvents } from './app-snapshot';
import { appWindows, windowAccounts } from './app-windows';
import { broadcast } from './broadcast';
import { calendarContext, calendarFor, eventTarget } from './calendar-context';
import { handle } from './ipc-handlers';
import { registerMeetingData } from './meeting-data-ipc';
import { askNative } from './meeting-dialogs';
import { MeetingExtrasStore } from './meeting-extras-store';
import { SlidingWindow } from './meeting-gate';
import { refreshMini } from './mini-window';
import { ReminderWindow } from './reminder-window';
import { dismissToastGroup } from './toasts';
import { createReminder } from './windows';

export function registerDataIpc() {
    const groupWrites = new SlidingWindow(30, 60_000);
    const groupWrite = () => {
        if (!groupWrites.allows(Date.now())) throw new Error('Слишком часто: подождите секунду');
        groupWrites.take(Date.now());
    };
    runtime.extras = new MeetingExtrasStore(runtime.service.demo);
    appWindows.reminderWindow = new ReminderWindow(
        () =>
            createReminder(
                runtime.service.settings.theme,
                runtime.service.settings.reminderPosition,
            ),
        visibleEvents,
    );
    registerMeetingData({
        service: runtime.service,
        calendarFor,
        eventTarget: runtime.accounts ? eventTarget : undefined,
        extras: runtime.extras,
        handle,
        groupWrite,
        broadcast,
        refreshMini,
        dismissReminders: (sender) => {
            const id = windowAccounts.get(sender)?.id ?? runtime.accounts?.primaryId;
            if (id) dropAccountNotifications(id);
            else {
                runtime.activeReminderToast = undefined;
                dismissToastGroup('reminder');
                appWindows.reminderWindow.close();
            }
        },
    });
    handle(IPC.recoverAccountData, (e, owner) => {
        const { calendar, check } = calendarContext(e.sender);
        return confirmAccountRecovery(
            calendar,
            owner,
            async (options) => {
                const reply = await askNative(options);
                check();
                return reply;
            },
            uiLang(),
        );
    });
    handle(IPC.getMcpState, (e) =>
        runtime.mcp.state(windowAccounts.get(e.sender)?.id ?? runtime.accounts?.primaryId),
    );
    handle(IPC.setMcpAccess, (e, access: unknown) => {
        if (runtime.accounts) accountSettings(e);
        const selected = windowAccounts.get(e.sender)?.id ?? runtime.accounts?.primaryId;
        return runtime.mcp.setAccess(access, selected, calendarContext(e.sender).check);
    });
    handle(IPC.setPrivacyMode, (e, enabled) => {
        const win = BrowserWindow.fromWebContents(e.sender);
        const known = [
            appWindows.popup,
            appWindows.calendarWin,
            appWindows.settingsWin,
            appWindows.createWin,
            appWindows.availabilityWin,
            appWindows.statsWin,
            appWindows.welcomeWin,
            appWindows.reminderWindow?.window,
        ];
        if (!win || !known.includes(win))
            throw new Error('Режим приватности доступен только в окнах приложения');
        runtime.service.setPrivacyMode(enabled);
    });
    handle(IPC.saveParticipantGroup, (e, account, input) => {
        groupWrite();
        return calendarFor(e.sender).saveParticipantGroup(account, input);
    });
    handle(IPC.deleteParticipantGroup, (e, account, id) => {
        groupWrite();
        calendarFor(e.sender).deleteParticipantGroup(account, id);
    });
    handle(IPC.getSupportReport, (e) =>
        supportReport(
            app.getVersion(),
            process.platform,
            process.arch,
            DEMO,
            calendarFor(e.sender).sync,
            calendarFor(e.sender).lastDiagnostics,
        ),
    );
}
