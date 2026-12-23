import { type BrowserWindow } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import { smoke } from '../src/main/smoke';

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
vi.mock('../src/main/log', () => ({ describeError: String }));
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});
function setup() {
    vi.useFakeTimers();
    const output = vi.spyOn(console, 'log').mockImplementation(() => {});
    const query = vi.fn<(script: string) => Promise<boolean>>().mockResolvedValue(true);
    const visible = vi.fn(() => true);
    const maximized = vi.fn(() => true);
    const read = () =>
        ({
            webContents: {
                capturePage: async () => ({ toPNG: () => Buffer.from('fixture') }),
                executeJavaScript: query,
            },
            isMaximized: maximized,
            isVisible: visible,
        }) as unknown as BrowserWindow;
    const hooks = {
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
    return { output, query, maximized, visible, hooks };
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

it('waits for the selected meeting and maximization before capturing a slow calendar', async () => {
    // Arrange
    const { hooks, query, maximized } = setup();
    const start = Date.now();
    query.mockImplementation(
        async (script) =>
            !script.includes('.calendar-view .calendar-inspector .detail') ||
            Date.now() - start >= 3000,
    );
    maximized.mockImplementation(() => Date.now() - start >= 3500);

    // Act
    const run = smoke('widget.png', hooks);
    await vi.advanceTimersByTimeAsync(3400);

    // Assert
    expect(query).toHaveBeenCalledWith(
        expect.stringContaining('.calendar-view .calendar-inspector .detail'),
    );
    expect(save).toHaveBeenCalledTimes(5);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    await run;
    expect(save).toHaveBeenLastCalledWith('widget-calendar.png', Buffer.from('fixture'));
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(vi.getTimerCount()).toBe(0);
});

it('waits for the window to become visible and retries a loading popup', async () => {
    // Arrange
    const { hooks, visible, query } = setup();
    query.mockResolvedValueOnce(false);
    visible.mockReturnValueOnce(false);

    // Act
    const run = smoke('widget.png', hooks);
    await vi.runAllTimersAsync();
    await run;

    // Assert
    expect(query).toHaveBeenCalledTimes(8);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
});

it.each(['.popup', '.settings', '.create', '.avail', '.stats', '.calendar-view', 'maximized'])(
    'keeps diagnostic screenshots and fails if %s never becomes ready',
    async (condition) => {
        // Arrange
        const { hooks, query, maximized } = setup();
        query.mockImplementation(async (script) => !script.includes(condition));
        maximized.mockReturnValue(condition !== 'maximized');

        // Act
        const run = smoke('widget.png', hooks);
        await vi.runAllTimersAsync();
        await run;

        // Assert
        expect(save).toHaveBeenCalledTimes(6);
        expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    },
);

it('bounds a stalled renderer query to 15 seconds', async () => {
    // Arrange
    const { hooks, query, output } = setup();
    query.mockReturnValueOnce(new Promise<boolean>(() => {}));

    // Act
    const run = smoke('widget.png', hooks);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await run;

    // Assert
    expect(output).toHaveBeenCalledWith(expect.stringContaining('popup=false'));
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(vi.getTimerCount()).toBe(0);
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
