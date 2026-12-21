import { EventEmitter } from 'node:events';
import { beforeEach, expect, it, vi } from 'vitest';

import { IPC, type OwaApi } from '../src/shared/types';

const bridge = vi.hoisted(() => ({
    exposeInMainWorld: vi.fn<(name: string, api: OwaApi) => void>(),
    invoke: vi.fn(),
    send: vi.fn(),
}));
// eslint-disable-next-line unicorn/prefer-event-target -- ipcRenderer exposes the Node EventEmitter contract.
const events = new EventEmitter();
vi.mock('electron', () => ({
    contextBridge: { exposeInMainWorld: bridge.exposeInMainWorld },
    ipcRenderer: Object.assign(events, { invoke: bridge.invoke, send: bridge.send }),
}));

await import('../src/preload');
const exposures = [...bridge.exposeInMainWorld.mock.calls];
const [[, api]] = exposures;
beforeEach(() => {
    bridge.invoke.mockReset();
    bridge.send.mockReset();
    events.removeAllListeners();
});

const subscriptions = {
    onPaletteRequested: 'paletteRequested',
    onConnectionProgress: 'connectionProgress',
    onSnapshot: 'snapshot',
    onCalendarSelection: 'calendarSelection',
    onReminder: 'reminder',
    onPopupShown: 'popupShown',
    onOpenEvent: 'openEvent',
    onCreatePrefill: 'createPrefill',
} as const satisfies Partial<Record<keyof OwaApi, keyof typeof IPC>>;

type Request = Exclude<keyof OwaApi, keyof typeof subscriptions | 'resizePopup'>;

// Keep the public argument order and channel contract independent of the preload implementation.
const groups = [
    [
        'showAllAccounts',
        'getMcpState',
        'getSupportReport',
        'checkForUpdates',
        'getSnapshot',
        'syncNow',
        'clearCache',
        'clearNotes',
        'openLog',
        'openSettings',
        'openAvailability',
        'getCalendarSelection',
        'openStats',
        'closeWindow',
        'quit',
        'getReminder',
        'getCreatePrefill',
        'hideMini',
        'openWelcome',
        'openPrivacyPolicy',
        'getFrequent',
        'forgetFrequent',
    ],
    [
        'rescheduleMeeting',
        'getMeetingTemplates',
        'addAccount',
        'removeAccount',
        'setPrimaryAccount',
        'selectAccount',
        'recoverAccountData',
        'setMcpAccess',
        'setPrivacyMode',
        'openUpdatePage',
        'setUpdateNotifications',
        'downloadUpdate',
        'installUpdate',
        'getDetails',
        'getAttendeesForSearch',
        'replyToMeeting',
        'openUrl',
        'copyText',
        'meetingMenu',
        'forgetCertificate',
        'getNote',
        'openCalendar',
        'exportMeetingStats',
        'snoozeReminder',
        'openCreateMeeting',
        'getExtraHistory',
        'alternativeTimes',
        'cancelMeeting',
        'pauseHotkeys',
    ],
    [
        'conference',
        'watchSlots',
        'reserveFocusPlan',
        'getPreparation',
        'saveMeetingTemplate',
        'deleteMeetingTemplate',
        'setAccountVisible',
        'saveParticipantGroup',
        'deleteParticipantGroup',
        'deferUpdate',
        'respond',
        'saveSettings',
        'testConnection',
        'trustCertificate',
        'setNote',
        'getAvailability',
        'getStatsEvents',
        'resolvePeople',
        'createMeeting',
        'getMeetingExtras',
        'saveExtraPreferences',
        'openEditMeeting',
        'editMeeting',
        'finishWelcome',
    ],
    ['openPreparationLink', 'renameAccount'],
    ['saveMeetingExtras'],
] satisfies Request[][];

it('exposes only the named widget API and accounts for every IPC channel', () => {
    expect(exposures).toEqual([['owa', api]]);
    expect(Object.keys(api).toSorted()).toEqual(
        [...groups.flat(), ...Object.keys(subscriptions), 'resizePopup'].toSorted(),
    );
    expect(Object.keys(IPC).toSorted()).toEqual(
        [...groups.flat(), ...Object.values(subscriptions), 'resizePopup'].toSorted(),
    );
});

it.each(groups.flatMap((methods, count) => methods.map((method) => ({ method, count }))))(
    'forwards $method arguments exactly once and returns the invoke result',
    async ({ method, count }) => {
        const args = Array.from({ length: count }, (_, index) => ({ index }));
        const reply = { method };
        bridge.invoke.mockResolvedValueOnce(reply);
        const result: unknown = Reflect.apply(
            api[method].bind(api) as (...values: unknown[]) => unknown,
            api,
            args,
        );
        expect(bridge.invoke).toHaveBeenCalledExactlyOnceWith(IPC[method], ...args);
        await expect(result).resolves.toBe(reply);
        expect(bridge.send).not.toHaveBeenCalled();
    },
);

it('uses fire and forget only for resizing the popup', () => {
    api.resizePopup(475);
    expect(bridge.send).toHaveBeenCalledExactlyOnceWith(IPC.resizePopup, 475);
    expect(bridge.invoke).not.toHaveBeenCalled();
});

it.each(Object.entries(subscriptions))(
    'isolates %s listeners and strips the Electron event',
    (method, name) => {
        const channel = IPC[name];
        const payload = { data: 'sample' };
        const subscribe = api[method as keyof typeof subscriptions].bind(api);
        const first = vi.fn();
        const second = vi.fn();
        const off = subscribe(first);
        const stop = subscribe(second);
        events.emit(channel, { sender: 'private' }, payload);
        expect(first.mock.calls).toEqual([
            name === 'paletteRequested' || name === 'popupShown' ? [] : [payload],
        ]);
        off();
        off();
        events.emit(channel, {}, payload);
        expect(first).toHaveBeenCalledTimes(1);
        expect(second).toHaveBeenCalledTimes(2);
        stop();
        expect(events.listenerCount(channel)).toBe(0);
    },
);
