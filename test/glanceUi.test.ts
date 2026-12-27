// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { MiniWidget } from '../src/renderer/mini-widget';
import { PrivateCalendar } from '../src/renderer/private-calendar';
import { Reminder } from '../src/renderer/reminder';
import { DEFAULT_PREFERENCES } from '../src/shared/meeting-extras';

import { demo, element, press, tick } from './demoScreen';
import { click, key, meeting, render, t } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([
    ['en', false, false, 'Review'],
    ['en', true, false, 'Meeting'],
    ['ru', false, true, 'Встреча'],
] as const)(
    'counts down to the earliest meeting with the correct disclosure level %#',
    async (lang, privacyMode, presentation, title) => {
        // Arrange
        const { snap } = await demo(`lang=${lang}`);
        snap.settings.privacyMode = privacyMode;
        if (presentation)
            snap.extraPreferences = { ...DEFAULT_PREFERENCES, profile: 'presentation' };
        const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
        snap.events = [
            { ...meeting, id: 'later', title: 'Later', start: at(60), end: at(90) },
            { ...meeting, start: at(30), end: at(60) },
        ];

        // Act
        await render(h(MiniWidget, { snap }));
        await tick();
        await press('.mini-open');

        // Assert
        expect(element('strong').textContent).toBe('00:29:59');
        expect(element('.mini-open span').textContent).toBe(title);
        expect(location.hash).toBe('#/calendar');
    },
);

it.each([true, false])(
    'closes the empty mini widget even when saving preferences fails (%s)',
    async (fail) => {
        // Arrange
        const { snap, api } = await demo(fail ? 'lang=en' : 'lang=ru');
        snap.events = [];
        const close = vi.spyOn(api, 'closeWindow');
        if (fail) vi.spyOn(api, 'hideMini').mockRejectedValue(new Error('offline'));

        // Act
        await render(h(MiniWidget, { snap }));
        await press('.mini-drag button');
        const saved = await api.getSnapshot();

        // Assert
        expect(element('.mini-open').textContent).toContain(
            fail ? 'No upcoming meetings' : 'Нет предстоящих встреч',
        );
        expect(close).toHaveBeenCalledTimes(fail ? 1 : 0);
        if (!fail) expect(saved.extraPreferences?.mini).toBe(false);
    },
);

it.each(['en', 'ru'])('opens the selected reminder in the calendar in %s', async (lang) => {
    // Arrange
    const { snap, api } = await demo(`many=1&lang=${lang}`);
    const payload = await api.getReminder();
    const close = vi.spyOn(api, 'closeWindow');
    await render(h(Reminder, { snap }));

    // Act
    await press('.stack > button:not(.primary)', 1);
    const selected = await api.getCalendarSelection();

    // Assert
    expect(document.querySelectorAll('.stack')).toHaveLength(2);
    expect(selected?.eventId).toBe(payload!.events[1].id);
    expect(close).toHaveBeenCalledOnce();
});

it('passes the join URL to Electron and supports snooze, dismiss and Escape', async () => {
    // Arrange
    const { snap, api } = await demo();
    const open = vi.spyOn(api, 'openUrl').mockResolvedValue(undefined);
    const close = vi.spyOn(api, 'closeWindow');
    const snooze = vi.spyOn(api, 'snoozeReminder');
    await render(h(Reminder, { snap }));

    // Act
    await press('.item .primary');
    await click(t.snooze(5));
    await click(t.dismiss);
    await key(window, 'Escape');

    // Assert
    expect(open).toHaveBeenCalledWith(expect.stringContaining('https://teams.microsoft.com/'));
    expect(snooze).toHaveBeenCalledExactlyOnceWith(5);
    expect(close).toHaveBeenCalledTimes(3);
});

it.each([
    [12, 5],
    [3, 2],
    [1, 1],
    [-2, 5],
])(
    'offers joining first and, %s minutes before the start, a %s minute snooze',
    async (before, expected) => {
        // Arrange
        const { snap, api } = await demo();
        const payload = await api.getReminder();
        const start = Date.parse(payload!.events[0].start);
        vi.setSystemTime(start - before * 60_000);
        const snooze = vi.spyOn(api, 'snoozeReminder');
        await render(h(Reminder, { snap }));

        // Act
        const first = element('.reminder .item button').className;
        await click(t.snooze(expected));

        // Assert
        expect(first).toContain('join-btn');
        expect(snooze).toHaveBeenCalledExactlyOnceWith(expected);
    },
);

it('redacts private details across day changes and reports a failed unlock', async () => {
    // Arrange
    const { snap, api } = await demo();
    const close = vi.spyOn(api, 'closeWindow');
    vi.spyOn(api, 'setPrivacyMode').mockRejectedValue(new Error('locked'));
    snap.events = (['declined', 'tentative', 'accepted', 'accepted'] as const).map(
        (responseType, i) => ({
            ...meeting,
            id: String(i),
            start: new Date().toISOString(),
            end: new Date(Date.now() + 3_600_000).toISOString(),
            isCancelled: i === 3,
            responseType,
            accountColor: '#000000',
        }),
    );
    await render(h(PrivateCalendar, { snap }));

    // Act
    await click(t.nextDay);
    const empty = document.body.textContent;
    await click(t.prevDay);
    await click(t.privacyOff);
    await click(t.close);

    // Assert
    expect(empty).toContain(t.noMeetings);
    expect(document.querySelectorAll('.private-event')).toHaveLength(4);
    expect(document.body.textContent).not.toContain(meeting.title);
    for (const value of [t.conflictDeclined, t.tentative, t.cancelled, t.privacyBusy, 'locked'])
        expect(document.body.textContent).toContain(value);
    expect(close).toHaveBeenCalledOnce();
});
