import { type Tray } from 'electron';

import { type CalendarEvent } from '../shared/types';

import { type McpController } from './mcp/controller';
import { type AppUpdates } from './appUpdates';
import { type CalendarAccounts } from './calendarAccounts';
import { type CalendarService } from './calendarService';
import { type HotkeyController } from './hotkeys';
import { type askNative } from './meetingDialogs';
import { type MeetingExtrasStore } from './meetingExtrasStore';
import { type ReminderScheduler } from './reminders';
import { type createNews } from './whatsNew';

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

    news!: ReturnType<typeof createNews>;

    updateDemo: UpdateDemo | undefined;

    mcp!: McpController;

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
