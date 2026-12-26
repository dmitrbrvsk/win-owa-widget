import { type IpcMainInvokeEvent, type WebContents } from 'electron';

import { previousOccurrence } from '../shared/calendar-planning';
import { IPC } from '../shared/types';
import { parseId } from '../shared/validate';

import { type CalendarService } from './calendar-service';
import { type MeetingExtrasStore } from './meeting-extras-store';
import { SlidingWindow } from './meeting-gate';
import { TemplateStorage } from './template-storage';

interface MeetingDataIpc {
    service: CalendarService;
    calendarFor?: (sender: WebContents) => CalendarService;
    eventTarget?: (id: unknown) => { calendar: CalendarService; id: string };
    extras: MeetingExtrasStore;
    handle: <A extends unknown[]>(
        channel: string,
        fn: (event: IpcMainInvokeEvent, ...args: A) => unknown,
    ) => void;
    groupWrite: () => void;
    broadcast: () => void;
    refreshMini: () => void;
    dismissReminders: (sender: WebContents) => void;
}

/** Local meeting metadata, reminder preferences and reusable meeting templates. */
export function registerMeetingData({
    service,
    calendarFor = () => service,
    eventTarget,
    extras,
    handle,
    groupWrite,
    broadcast,
    refreshMini,
    dismissReminders,
}: MeetingDataIpc) {
    const templates = new TemplateStorage(service.demo);
    const localReads = new SlidingWindow(60, 60_000);
    const localAccount = (calendar: CalendarService, account: unknown) => {
        const current = calendar.participantGroupState().account;
        if (service.settings.privacyMode || account !== current)
            throw new Error('Account changed or privacy mode is enabled');
        return current;
    };
    const extraEvent = (id: unknown) => {
        if (eventTarget) return eventTarget(id);
        const key = parseId(id);
        if (service.events.every((e) => e.id !== key)) throw new Error('Meeting not loaded');
        return { calendar: service, id: key };
    };
    const localRead = () => {
        const now = Date.now();
        if (!localReads.allows(now)) throw new Error('Too many local data requests');
        localReads.take(now);
    };
    handle(IPC.getMeetingExtras, (e, account, id) => {
        localRead();
        localAccount(calendarFor(e.sender), account);
        const target = extraEvent(id);
        return extras.get(target.calendar.participantGroupState().account, target.id);
    });
    handle(IPC.getPreparation, (e, account, id) => {
        localRead();
        localAccount(calendarFor(e.sender), account);
        const target = extraEvent(id);
        const owner = target.calendar.participantGroupState().account;
        const event = target.calendar.events.find((item) => item.id === target.id);
        if (!event) throw new Error('Meeting not loaded');
        const previous = previousOccurrence(event, target.calendar.events);
        return {
            note: target.calendar.getNote(target.id),
            extras: extras.get(owner, target.id),
            ...(previous
                ? {
                      previous: {
                          start: previous.start,
                          note: target.calendar.getNote(previous.id),
                          tasks: extras.get(owner, previous.id).tasks.filter((task) => !task.done),
                      },
                  }
                : {}),
        };
    });
    handle(IPC.saveMeetingExtras, (e, account, id, raw, base) => {
        groupWrite();
        localAccount(calendarFor(e.sender), account);
        const target = extraEvent(id);
        target.calendar.local.assertWritable();
        const saved = extras.update(
            target.calendar.participantGroupState().account,
            target.id,
            raw,
            base,
        );
        broadcast();
        return saved;
    });
    handle(IPC.saveExtraPreferences, (e, account, raw) => {
        groupWrite();
        const calendar = calendarFor(e.sender);
        calendar.local.assertWritable();
        const owner = localAccount(calendar, account);
        const previous = extras.preferences(owner);
        extras.setPreferences(owner, raw);
        if (previous.profile !== extras.preferences(owner).profile) {
            dismissReminders(e.sender);
        }
        refreshMini();
        broadcast();
    });
    handle(IPC.getExtraHistory, (e, account) => {
        localRead();
        return extras.history(localAccount(calendarFor(e.sender), account));
    });
    handle(IPC.hideMini, (e) => {
        groupWrite();
        const calendar = calendarFor(e.sender);
        calendar.local.assertWritable();
        extras.setPreferences(calendar.participantGroupState().account, { mini: false });
        refreshMini();
        broadcast();
    });
    handle(IPC.getMeetingTemplates, (e, account) => {
        const owner = localAccount(calendarFor(e.sender), account);
        localRead();
        return templates.list(owner);
    });
    handle(IPC.saveMeetingTemplate, (e, account, input) => {
        groupWrite();
        const calendar = calendarFor(e.sender);
        calendar.local.assertWritable();
        return templates.save(localAccount(calendar, account), input);
    });
    handle(IPC.deleteMeetingTemplate, (e, account, id) => {
        groupWrite();
        const calendar = calendarFor(e.sender);
        calendar.local.assertWritable();
        return templates.remove(localAccount(calendar, account), id);
    });
}
