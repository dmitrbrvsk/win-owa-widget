import { app, type BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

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
        const capture = async (
            name: string,
            win: () => BrowserWindow | undefined,
            selector = name,
        ) => {
            await sleep(2500);
            const target = win();
            if (!target) throw new Error(`Missing window ${name}`);
            const path = name === 'popup' ? out : `${out.replace(/\.png$/i, '')}-${name}.png`;
            writeFileSync(path, (await target.webContents.capturePage()).toPNG());
            return (
                ((await target.webContents.executeJavaScript(
                    `!!document.querySelector(".${selector}")`,
                )) as unknown) === true
            );
        };
        showPopup();
        const popupOk = await capture('popup', () => popup());
        openSettings();
        const settingsOk = await capture('settings', () => settingsWin());
        openCreateMeeting();
        const createOk = await capture('create', () => createWin());
        openAvailability();
        const availabilityOk = await capture('availability', availabilityWin, 'avail');
        openStats();
        const statsOk = await capture('stats', () => statsWin());
        openCalendar({
            day: calendarDateValue(new Date()),
            eventId: service.events.find((event) => !event.isAllDay)?.id,
        });
        await sleep(2500);
        writeFileSync(
            `${out.replace(/\.png$/i, '')}-calendar.png`,
            (await calendarWin()!.webContents.capturePage()).toPNG(),
        );
        const calendarOk =
            ((await calendarWin()!.webContents.executeJavaScript(
                '!!document.querySelector(".calendar-view") && !!document.querySelector(".calendar-inspector .detail")',
            )) as unknown) === true;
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
