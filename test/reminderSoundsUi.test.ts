// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { PrivateCalendar } from '../src/renderer/PrivateCalendar';
import { Reminder } from '../src/renderer/Reminder';
import { ReminderOptions } from '../src/renderer/ReminderOptions';
import { playReminderSound } from '../src/renderer/reminderSound';
import { privateEvent } from '../src/shared/privacy';
import { SOUND_OPTIONS } from '../src/shared/reminderOptions';
import { sanitizeSettings } from '../src/shared/validateSettings';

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
