// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { PrivateCalendar } from '../src/renderer/private-calendar';
import { Reminder } from '../src/renderer/reminder';
import { ReminderOptions } from '../src/renderer/reminder-options';
import { playReminderSound } from '../src/renderer/reminder-sound';
import { privateEvent } from '../src/shared/privacy';
import { SOUND_OPTIONS } from '../src/shared/reminder-options';
import { sanitizeSettings } from '../src/shared/validate-settings';

import { choose, demo, tick } from './demoScreen';
import { click, meeting, render, snapshot } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

function audio() {
    const close = vi.fn().mockResolvedValue(undefined);
    const param = {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
    };
    const osc = {
        frequency: param,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        addEventListener: vi.fn<(name: string, ended: () => void) => void>(),
    };
    vi.stubGlobal(
        'AudioContext',
        class {
            currentTime = 0;
            resume = vi.fn().mockResolvedValue(undefined);
            close = close;
            createOscillator = vi.fn(() => osc);
            createGain = vi.fn(() => ({ gain: param, connect: vi.fn() }));
        },
    );
    return { osc, close };
}

it.each(SOUND_OPTIONS)('previews %s and releases its audio context', async (sound) => {
    const { osc, close } = audio();
    const { settings } = snapshot();
    expect(sanitizeSettings({ reminderSound: sound }, settings).reminderSound).toBe(sound);
    await playReminderSound(sound);
    if (sound === 'silent' || sound === 'default') expect(osc.start).not.toHaveBeenCalled();
    else {
        expect(osc.start).toHaveBeenCalledOnce();
        osc.addEventListener.mock.calls[0][1]();
        expect(close).toHaveBeenCalledOnce();
    }
    expect(sanitizeSettings({ reminderSound: 'bad' }, settings).reminderSound).toBe('default');
});
it('previews without saving and reports a missing audio device', async () => {
    const save = vi.fn();
    const settings = { ...snapshot().settings, reminderSound: 'drop' as const };
    await render(h(ReminderOptions, { settings, save, lang: 'en' }));
    await click('Preview');
    expect(document.body.textContent).toContain('Cannot play sound');
    expect(save).not.toHaveBeenCalled();
    await choose('[aria-label="Reminder sound"]', 'silent');
    expect(save).toHaveBeenCalledWith({ ...settings, reminderSound: 'silent' });
});
it('plays only once per displayed batch, even when settings refresh', async () => {
    const { osc } = audio();
    const { snap } = await demo('many=1&lang=en');
    snap.settings.reminderSound = 'bell';
    await render(h(Reminder, { snap }));
    await tick();
    await render(
        h(Reminder, { snap: { ...snap, settings: { ...snap.settings, reminderSound: 'spark' } } }),
    );
    await tick();
    expect(osc.start).toHaveBeenCalledOnce();
    osc.addEventListener.mock.calls.at(-1)![1]();
});

it('sets the reminder window position in Russian', async () => {
    const save = vi.fn();
    const { settings } = snapshot();
    await render(h(ReminderOptions, { settings, save, lang: 'ru' }));
    await choose('[aria-label="Положение окна напоминания"]', 'top-center');
    expect(save).toHaveBeenCalledWith({ ...settings, reminderPosition: 'top-center' });
});

it('plays once when the regular reminder follows a warning for the same meeting', async () => {
    const { osc } = audio();
    const { api, snap } = await demo('lang=en');
    snap.settings.reminderSound = 'bell';
    const [event] = snap.events;
    const warning = {
        events: [event],
        callAlerts: [{ id: event.id, kind: 'missing' as const }],
        regularIds: [],
    };
    vi.spyOn(api, 'getReminder').mockResolvedValue(warning);
    const subscribe = vi.spyOn(api, 'onReminder');
    await render(h(Reminder, { snap }));
    expect(osc.start).not.toHaveBeenCalled();
    const send = subscribe.mock.calls[0][0];
    const due = { ...warning, regularIds: [event.id] };
    await act(async () => {
        send(due);
        send(due);
    });
    expect(osc.start).toHaveBeenCalledOnce();
    osc.addEventListener.mock.calls.at(-1)![1]();
});

it('measures all stacked meetings and keeps snooze outside the scroll area', async () => {
    const { api, snap } = await demo('many=1&lang=en');
    const resize = vi.spyOn(api, 'resizePopup');
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function measure(
        this: HTMLElement,
    ) {
        return this.classList.contains('reminder-list') ? 540 : 200;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(120);
    await render(h(Reminder, { snap }));
    expect(resize).toHaveBeenCalledWith(620);
    expect(document.querySelectorAll('.reminder-list.scroll .item')).toHaveLength(2);
    expect(document.querySelector('.reminder > .btns button')).toBeTruthy();
    expect(document.querySelector('.reminder > .reminder-head')).toBeTruthy();
});

it('keeps one sound for a reminder when switching privacy on and off', async () => {
    const { osc } = audio();
    const { snap, api } = await demo('lang=en');
    snap.settings.reminderSound = 'bell';
    snap.events = [meeting];
    vi.spyOn(api, 'getReminder').mockResolvedValue({ events: [meeting] });
    const subscribe = vi.spyOn(api, 'onReminder');
    await render(h(Reminder, { snap }));
    await tick(1);
    expect(osc.start).toHaveBeenCalledOnce();

    await render(
        h(PrivateCalendar, {
            snap: {
                ...snap,
                events: [privateEvent(meeting)],
                settings: { ...snap.settings, privacyMode: true },
            },
        }),
    );
    await render(h(Reminder, { snap }));
    await tick(1);

    expect(osc.start).toHaveBeenCalledOnce();
    osc.addEventListener.mock.calls.at(-1)![1]();
    const moved = { ...meeting, start: new Date(Date.parse(meeting.start) + 60_000).toISOString() };
    await render(h(Reminder, { snap: { ...snap, events: [moved] } }));
    const send = subscribe.mock.calls.at(-1)![0];
    await act(async () => {
        send({ events: [moved] });
        send({ events: [moved] });
    });
    expect(osc.start).toHaveBeenCalledTimes(2);
    osc.addEventListener.mock.calls.at(-1)![1]();
});

it('plays only for a live occurrence and ignores stale entries in a mixed batch', async () => {
    const { osc } = audio();
    const { api, snap } = await demo('lang=en');
    snap.settings.reminderSound = 'bell';
    const old = { ...meeting, id: 'moved' };
    const removed = { ...meeting, id: 'removed' };
    const cancelled = { ...meeting, id: 'cancelled' };
    const declined = { ...meeting, id: 'declined' };
    const stale = [old, removed, cancelled, declined];
    const live = { ...meeting, id: 'current', title: 'Current' };
    snap.events = [
        { ...old, start: new Date(Date.parse(old.start) + 60_000).toISOString() },
        { ...cancelled, isCancelled: true },
        { ...declined, responseType: 'declined' },
        live,
    ];
    vi.spyOn(api, 'getReminder').mockResolvedValue({ events: stale });
    const subscribe = vi.spyOn(api, 'onReminder');

    await render(h(Reminder, { snap }));
    expect(osc.start).not.toHaveBeenCalled();
    expect(document.querySelector('.reminder')).toBeNull();

    await act(async () => subscribe.mock.calls[0][0]({ events: [...stale, live] }));
    expect(osc.start).toHaveBeenCalledOnce();
    expect(document.querySelectorAll('.reminder-list .item')).toHaveLength(1);
    expect(document.querySelector('.reminder-list .name')?.textContent).toBe('Current');
    osc.addEventListener.mock.calls.at(-1)![1]();
});

it('reveals a new leading reminder or warning without scrolling on ordinary updates', async () => {
    const { api, snap } = await demo('lang=en');
    const earlier = { ...meeting, id: 'earlier' };
    const next = { ...meeting, id: 'urgent' };
    snap.events = [earlier, next];
    vi.spyOn(api, 'getReminder').mockResolvedValue({ events: [earlier] });
    const subscribe = vi.spyOn(api, 'onReminder');
    await render(h(Reminder, { snap }));
    const body = document.querySelector<HTMLElement>('.reminder-list')!;
    const send = subscribe.mock.calls[0][0];
    body.scrollTop = 90;
    await act(async () => send({ events: [earlier] }));
    expect(body.scrollTop).toBe(90);

    await act(async () => send({ events: [next, earlier] }));
    expect(body.scrollTop).toBe(0);
    body.scrollTop = 115;
    await act(async () =>
        send({
            events: [next, earlier],
            callAlerts: [{ id: next.id, kind: 'missing' }],
        }),
    );
    expect(body.scrollTop).toBe(0);
    expect(body.textContent).toContain('No call link found');
});
