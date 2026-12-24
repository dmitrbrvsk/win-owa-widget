import { app, type BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

import { calendarDateValue } from '../shared/calendar';
import { type FullSnapshotMessage } from '../shared/snapshotTypes';
import { type CalendarEvent, type CalendarSelection, IPC } from '../shared/types';

import { describeError } from './log';
import { popupSize } from './windows';

async function checkNewsLayout(win: BrowserWindow) {
    const page = win.webContents;
    async function check(size: Parameters<typeof popupSize>[0]) {
        const viewSize = popupSize(size);
        page.enableDeviceEmulation({
            screenPosition: 'desktop',
            screenSize: viewSize,
            viewPosition: { x: 0, y: 0 },
            deviceScaleFactor: 0,
            viewSize,
            scale: 1,
        });
        await page.executeJavaScript(`(async () => {
            for (let i = 0; i < 50; i++) {
                if (innerWidth === ${viewSize.width} && innerHeight === ${viewSize.height}) break;
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            if (innerWidth !== ${viewSize.width} || innerHeight !== ${viewSize.height})
                throw Error('Unexpected viewport for ${size}');
            for (const selector of ['.news-actions .btn', '.news-actions .primary', '.banner .primary', '.timeline', '.foot']) {
                const el = document.querySelector(selector);
                const rect = el.getBoundingClientRect();
                if (rect.height < (selector === '.timeline' ? 80 : 16) ||
                    ![rect.top + 2, rect.bottom - 2].every(y =>
                        el.contains(document.elementFromPoint(rect.left + rect.width / 2, y))))
                    throw Error('Clipped ' + selector + ' at ${size}');
            }
        })()`);
    }
    try {
        await check('compact');
        await check('regular');
        await check('large');
    } finally {
        page.disableDeviceEmulation();
    }
}

type ReadWindow = () => BrowserWindow | undefined;
interface Hooks {
    snapshot: () => FullSnapshotMessage;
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
        snapshot,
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
        const win = popup();
        if (!win) throw new Error('Missing popup');
        const page = win.webContents;
        const snap = snapshot();
        const meeting = snap.events.find((event) => !event.isAllDay && event.joinUrl);
        if (!meeting) throw new Error('Missing demo meeting');
        page.send(IPC.snapshot, {
            ...snap,
            events: snap.events.map((event) =>
                event === meeting
                    ? {
                          ...event,
                          start: new Date(Date.now() - 60_000).toISOString(),
                          end: new Date(Date.now() + 600_000).toISOString(),
                          favorite: true,
                      }
                    : event,
            ),
            updateNotice: { enabled: true, availableVersion: '9.0.0' },
            whatsNew: { enabled: true, pending: true, latest: snap.version },
        });
        const waitFor = async (selector: string, remaining = 50): Promise<void> => {
            if ((await page.executeJavaScript(`!!document.querySelector('${selector}')`)) === true)
                return;
            if (!remaining) throw new Error(`Missing ${selector}`);
            await sleep(50);
            return waitFor(selector, remaining - 1);
        };
        const openNews = async () => {
            await waitFor('.news-card .btn');
            await page.executeJavaScript("document.querySelector('.news-card .btn').click()");
            await waitFor('.news-card dialog[open]');
        };
        await waitFor('.news-card');
        await checkNewsLayout(win);
        await openNews();
        await page.executeJavaScript(`document.querySelector('.news-card dialog').dispatchEvent(
            new KeyboardEvent('keydown', { bubbles: true, code: 'KeyF', key: 'f', ctrlKey: true })
        )`);
        await sleep(150);
        await waitFor('.news-card dialog[open]');
        page.send(IPC.popupShown);
        await waitFor('.news-card:not(:has(dialog[open]))');
        await openNews();
        page.send(IPC.openEvent, meeting.id);
        await waitFor('body:not(:has(dialog[open])) .detail');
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
            `SMOKE ${all ? 'ok' : 'FAIL'} popup=${popupOk} news=compact,regular,large settings=${settingsOk} create=${createOk} availability=${availabilityOk} stats=${statsOk} calendar=${calendarOk} maximized=${calendarMaximized} tray-tooltip="${lastTooltip().replaceAll('\n', ' | ')}" events=${service.events.length}`,
        );
        app.exit(all ? 0 : 1);
    } catch (e) {
        // eslint-disable-next-line no-console -- Development-only smoke output is consumed by CI and must remain visible in the job log.
        console.log(`SMOKE FAIL ${describeError(e)}`);
        app.exit(1);
    }
}
