import { type IpcMainInvokeEvent } from 'electron';

import { IPC } from '../shared/types';
import { parseId } from '../shared/validate';

import { type CalendarService } from './calendarService';
import { type MeetingExtrasStore } from './meetingExtrasStore';
import { SlidingWindow } from './meetingGate';
import { TemplateStorage } from './templateStorage';

interface MeetingDataIpc {
    service: CalendarService;
    extras: MeetingExtrasStore;
    handle: <A extends unknown[]>(
        channel: string,
        fn: (event: IpcMainInvokeEvent, ...args: A) => unknown,
    ) => void;
    groupWrite: () => void;
    broadcast: () => void;
    refreshMini: () => void;
    dismissReminders: () => void;
}

/** Local meeting metadata, reminder preferences and reusable meeting templates. */
export function registerMeetingData({
    service,
    extras,
    handle,
    groupWrite,
    broadcast,
    refreshMini,
    dismissReminders,
}: MeetingDataIpc) {
    const templates = new TemplateStorage(service.demo);
    const localReads = new SlidingWindow(60, 60_000);
    const localAccount = (account: unknown) => {
        const current = service.participantGroupState().account;
        if (service.settings.privacyMode || account !== current)
            throw new Error('Account changed or privacy mode is enabled');
        return current;
    };
    const extraEvent = (id: unknown) => {
        const key = parseId(id);
        if (!service.events.some((e) => e.id === key)) throw new Error('Meeting not loaded');
        return key;
    };
    const localRead = () => {
        const now = Date.now();
        if (!localReads.allows(now)) throw new Error('Too many local data requests');
        localReads.take(now);
    };
    handle(IPC.getMeetingExtras, (_e, account, id) => {
        localRead();
        return extras.get(localAccount(account), extraEvent(id));
    });
    handle(IPC.saveMeetingExtras, (_e, account, id, raw, base) => {
        groupWrite();
        service.local.assertWritable();
        const saved = extras.update(localAccount(account), extraEvent(id), raw, base);
        broadcast();
        return saved;
    });
    handle(IPC.saveExtraPreferences, (_e, account, raw) => {
        groupWrite();
        service.local.assertWritable();
        const owner = localAccount(account);
        const previous = extras.preferences(owner);
        extras.setPreferences(owner, raw);
        if (previous.profile !== extras.preferences(owner).profile) {
            dismissReminders();
        }
        refreshMini();
        broadcast();
    });
    handle(IPC.getExtraHistory, (_e, account) => {
        localRead();
        return extras.history(localAccount(account));
    });
    handle(IPC.hideMini, () => {
        groupWrite();
        service.local.assertWritable();
        extras.setPreferences(service.participantGroupState().account, { mini: false });
        refreshMini();
        broadcast();
    });
    handle(IPC.getMeetingTemplates, (_e, account) => {
        const owner = localAccount(account);
        localRead();
        return templates.list(owner);
    });
    handle(IPC.saveMeetingTemplate, (_e, account, input) => {
        groupWrite();
        service.local.assertWritable();
        return templates.save(localAccount(account), input);
    });
    handle(IPC.deleteMeetingTemplate, (_e, account, id) => {
        groupWrite();
        service.local.assertWritable();
        return templates.remove(localAccount(account), id);
    });
}
