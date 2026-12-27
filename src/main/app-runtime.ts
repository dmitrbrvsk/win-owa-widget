import { type Tray } from 'electron';

import { type CalendarEvent } from '../shared/types';

import { type McpController } from './mcp/controller';
import { type AppUpdates } from './app-updates';
import { type CalendarAccounts } from './calendar-accounts';
import { type CalendarService } from './calendar-service';
import { type HotkeyController } from './hotkeys';
import { type MailWatch } from './mail-watch';
import { type askNative } from './meeting-dialogs';
import { type MeetingExtrasStore } from './meeting-extras-store';
import { type ReminderScheduler } from './reminders';

// Only the separate Electron test entry supplies a simulated installed copy before app.ready.
export interface UpdateDemo {
    version: string;
    installer: (changed: () => void) => AppUpdates['installer'];
    confirm?: typeof askNative;
}

class AppRuntime {
    tray: Tray | undefined;

    service!: CalendarService;

    appUpdates!: AppUpdates;

    updateDemo: UpdateDemo | undefined;

    mcp!: McpController;

    mailWatch: MailWatch | undefined;

    accounts: CalendarAccounts | undefined;

    reminders!: ReminderScheduler;

    extras!: MeetingExtrasStore;

    quitting = false;

    hotkeys!: HotkeyController;

    taskbarLight = false;

    activeReminderToast:
        { events: CalendarEvent[]; displayed: (shown: CalendarEvent[]) => void } | undefined;
}

export const runtime = new AppRuntime();
