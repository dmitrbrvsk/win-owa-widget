import { type BrowserWindow } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import { smoke } from '../src/main/smoke';
import { type FullSnapshotMessage } from '../src/shared/snapshotTypes';

const { exit, save } = vi.hoisted(() => ({ exit: vi.fn(), save: vi.fn() }));
vi.mock('electron', () => ({
    app: {
        exit,
        getAppMetrics: () => [
            { type: 'Browser', memory: { workingSetSize: 1024 } },
            { type: 'Tab', name: 'Popup', memory: { workingSetSize: 2048 } },
        ],
    },
}));
vi.mock('node:fs', () => ({ writeFileSync: save }));
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));
vi.mock('../src/main/log', () => ({ describeError: String }));
afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
});
function setup() {
    const output = vi.spyOn(console, 'log').mockImplementation(() => {});
    const query = vi.fn(async () => true);
    const maximized = vi.fn(() => true);
    const read = () =>
        ({
            webContents: {
                capturePage: async () => ({ toPNG: () => Buffer.from('fixture') }),
                executeJavaScript: (code: string) =>
                    code.includes('document.querySelector("') ? query() : Promise.resolve(true),
                enableDeviceEmulation: vi.fn(),
                disableDeviceEmulation: vi.fn(),
                send: vi.fn(),
            },
            isMaximized: maximized,
        }) as unknown as BrowserWindow;
    const hooks = {
        snapshot: () => ({ events: demoEvents(), version: '1.16.1' }) as FullSnapshotMessage,
        popup: read,
        settingsWin: read,
        createWin: read,
        availabilityWin: read,
        calendarWin: read,
        statsWin: read,
        showPopup: vi.fn(),
        openCreateMeeting: vi.fn(),
        openSettings: vi.fn(),
        openStats: vi.fn(),
        openAvailability: vi.fn(),
        openCalendar: vi.fn(),
        service: { events: demoEvents() },
        lastTooltip: () => 'first\nsecond',
    };
    return { output, query, maximized, hooks };
}
it('captures all six windows and reports process memory and the tray tooltip', async () => {
    // Arrange
    const { hooks, output } = setup();

    // Act
    await smoke('widget.png', hooks);

    // Assert
    expect(save.mock.calls.map(([path]) => path as string)).toEqual([
        'widget.png',
        'widget-settings.png',
        'widget-create.png',
        'widget-availability.png',
        'widget-stats.png',
        'widget-calendar.png',
    ]);
    expect(hooks.openCalendar).toHaveBeenCalledWith(
        expect.objectContaining({ eventId: hooks.service.events[2].id }),
    );
    expect(output).toHaveBeenCalledWith(expect.stringContaining('total=3MB'));
    expect(output).toHaveBeenCalledWith(expect.stringContaining('first | second'));
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
});

it.each([0, 1, 2, 3, 4, 5, 6])('fails the smoke run when window check %i fails', async (index) => {
    // Arrange
    const { hooks, query, maximized } = setup();
    let check = -1;
    query.mockImplementation(async () => {
        check += 1;
        return check !== index;
    });
    maximized.mockReturnValue(index !== 6);

    // Act
    await smoke('widget.png', hooks);

    // Assert
    expect(save).toHaveBeenCalledTimes(6);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
});

it('aborts capture with a diagnostic when the settings window is missing', async () => {
    // Arrange
    const { hooks, output } = setup();

    // Act
    await smoke('widget.png', { ...hooks, settingsWin: () => {} });

    // Assert
    expect(output).toHaveBeenCalledWith(expect.stringContaining('Missing window settings'));
    expect(save).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(1);
});
