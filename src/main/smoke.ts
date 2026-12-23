import { app, type BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';

import { calendarDateValue } from '../shared/calendar';
import { type CalendarEvent, type CalendarSelection } from '../shared/types';

import { describeError } from './log';

type ReadWindow = () => BrowserWindow | undefined;
interface Hooks {
    showPopup: () => void;
    openSettings: () => void;
    openCreateMeeting: () => void;
    openAvailability: () => void;
    openStats: () => void;
    openCalendar: (s: CalendarSelection) => void;
    service: { events: CalendarEvent[] };
    popup: ReadWindow;
    settingsWin: ReadWindow;
    createWin: ReadWindow;
    availabilityWin: ReadWindow;
    statsWin: ReadWindow;
    calendarWin: ReadWindow;
    lastTooltip: () => string;
}

const WINDOW_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 100;

async function waitForWindow(target: BrowserWindow, selector: string, requireMaximized: boolean) {
    // The renderer can still be showing the loading fallback after ready-to-show.
    // Keep the deadline in the main process in case the renderer stops responding.
    const timeout = Promise.withResolvers<null>();
    const timer = setTimeout(() => timeout.resolve(null), WINDOW_TIMEOUT_MS);
    const query = `!!document.querySelector(${JSON.stringify(selector)})`;
    try {
        for (;;) {
            // eslint-disable-next-line no-await-in-loop -- Keep only one renderer query in flight.
            const ready: unknown = await Promise.race([
                timeout.promise,
                target.webContents.executeJavaScript(query),
            ]);
            if (ready === null) return false;
            if (ready === true && target.isVisible() && (!requireMaximized || target.isMaximized()))
                return true;
            // eslint-disable-next-line no-await-in-loop -- Yield to Electron between readiness checks.
            await new Promise<void>((resolve) => {
                setTimeout(resolve, POLL_INTERVAL_MS);
            });
        }
    } finally {
        clearTimeout(timer);
    }
}

export async function smoke(
    out: string,
    {
        showPopup,
        openSettings,
        openCreateMeeting,
        openAvailability,
        openStats,
        openCalendar,
        service,
        popup,
        settingsWin,
        createWin,
        availabilityWin,
        statsWin,
        calendarWin,
        lastTooltip,
    }: Hooks,
) {
    try {
        const capture = async (name: string, win: ReadWindow, selector = `.${name}`) => {
            const target = win();
            if (!target) throw new Error(`Missing window ${name}`);
            const ready = await waitForWindow(target, selector, name === 'calendar');
            // Preserve a diagnostic screenshot even when the expected content never appeared.
            const path = name === 'popup' ? out : `${out.replace(/\.png$/i, '')}-${name}.png`;
            writeFileSync(path, (await target.webContents.capturePage()).toPNG());
            return ready;
        };
        showPopup();
        const popupOk = await capture('popup', popup);
        openSettings();
        const settingsOk = await capture('settings', settingsWin);
        openCreateMeeting();
        const createOk = await capture('create', createWin);
        openAvailability();
        const availabilityOk = await capture('availability', availabilityWin, '.avail');
        openStats();
        const statsOk = await capture('stats', statsWin);
        openCalendar({
            day: calendarDateValue(new Date()),
            eventId: service.events.find((event) => !event.isAllDay)?.id,
        });
        const calendarOk = await capture(
            'calendar',
            calendarWin,
            '.calendar-view .calendar-inspector .detail',
        );
        const calendarMaximized = calendarWin()!.isMaximized();
        const metrics = app
            .getAppMetrics()
            .map(
                (m) =>
                    `${m.type}${m.name ? `(${m.name})` : ''}=${Math.round(m.memory.workingSetSize / 1024)}MB`,
            );
        const total = Math.round(
            app.getAppMetrics().reduce((a, m) => a + m.memory.workingSetSize, 0) / 1024,
        );
        // eslint-disable-next-line no-console -- Development-only smoke output is consumed by CI and must remain visible in the job log.
        console.log(`SMOKE memory total=${total}MB ${metrics.join(' ')}`);
        const all =
            popupOk &&
            settingsOk &&
            createOk &&
            availabilityOk &&
            statsOk &&
            calendarOk &&
            calendarMaximized;
        // eslint-disable-next-line no-console -- Development-only smoke output is consumed by CI and must remain visible in the job log.
        console.log(
            `SMOKE ${all ? 'ok' : 'FAIL'} popup=${popupOk} settings=${settingsOk} create=${createOk} availability=${availabilityOk} stats=${statsOk} calendar=${calendarOk} maximized=${calendarMaximized} tray-tooltip="${lastTooltip().replaceAll('\n', ' | ')}" events=${service.events.length}`,
        );
        app.exit(all ? 0 : 1);
    } catch (e) {
        // eslint-disable-next-line no-console -- Development-only smoke output is consumed by CI and must remain visible in the job log.
        console.log(`SMOKE FAIL ${describeError(e)}`);
        app.exit(1);
    }
}
