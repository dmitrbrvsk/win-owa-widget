// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { ReschedulePreview } from '../src/renderer/calendar-drag';
import { CommandPalette } from '../src/renderer/command-palette';
import { EventOptionsHint, EventTimeFacts } from '../src/renderer/event-time-facts';
import { Popup } from '../src/renderer/popup';
import { dict } from '../src/shared/i18n';

import { demo, element, press, tick } from './demoScreen';
import { click, key, meeting, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it.each(['en', 'ru'] as const)(
    'shows private, all-day and cancellation indicators together in %s',
    async (lang) => {
        // Arrange
        await demo();
        const event = {
            ...meeting,
            isAllDay: true,
            isPrivate: true,
            isCancelled: true,
            isRecurring: true,
            end: '2027-01-12T10:00:00+03:00',
        };
        const labels = dict(lang);

        // Act
        await render(
            h(
                'div',
                null,
                h(EventOptionsHint, { event, lang }),
                h(EventTimeFacts, { event, lang, t: labels }),
            ),
        );

        // Assert
        expect(document.body.textContent).toContain(labels.cancelled);
        expect(document.body.textContent).toContain(labels.recurring);
        expect(document.body.textContent).toContain(
            lang === 'ru' ? 'Личное в Exchange' : 'Private in Exchange',
        );
    },
);

it('rolls today forward at midnight and leaves a manually selected day alone', async () => {
    // Arrange
    const { snap } = await demo();
    vi.setSystemTime(new Date(2027, 0, 11, 23, 59, 59));
    const tomorrow = {
        ...meeting,
        id: 'next',
        title: 'Tuesday architecture session',
        start: new Date(2027, 0, 12, 10).toISOString(),
        end: new Date(2027, 0, 12, 11).toISOString(),
    };
    snap.events = [tomorrow];
    await render(h(Popup, { snap }));

    // Act
    await tick(16_000);
    const next = document.body.textContent;
    await click(t.prevDay);
    const yesterday = document.body.textContent;
    vi.setSystemTime(new Date(2027, 0, 12, 23, 59, 59));
    await tick(16_000);
    const stayed = document.body.textContent;

    // Assert
    expect(next).toContain('Tuesday architecture session');
    expect(yesterday).not.toContain('Tuesday architecture session');
    expect(stayed).not.toContain('Tuesday architecture session');
});

it('joins the live meeting, opens statistics and expands a search hit in the calendar', async () => {
    // Arrange
    const { snap, api } = await demo();
    snap.settings.showStatsButton = true;
    const join = vi.spyOn(api, 'openUrl').mockResolvedValue(undefined);
    const open = vi.spyOn(api, 'openCalendar');
    await render(h(Popup, { snap }));

    // Act
    await press('.banner .primary');
    await click(t.statsTitle);
    const stats = location.hash;
    await click(t.search);
    const input = element<HTMLInputElement>('.search-input');
    await typeText(input, 'Design review');
    await key(input, 'Enter');
    await press('.detail-head button', 1);

    // Assert
    expect(join).toHaveBeenCalledOnce();
    expect(stats).toBe('#/stats');
    expect(open.mock.calls[0][0]?.eventId).toBe(
        snap.events.find((e) => e.title.startsWith('Design review'))?.id,
    );
});

it('surfaces calendar and privacy IPC failures in the popup', async () => {
    // Arrange
    const { snap, api } = await demo();
    vi.spyOn(api, 'openCalendar').mockRejectedValue(new Error('calendar unavailable'));
    vi.spyOn(api, 'setPrivacyMode').mockRejectedValue(new Error('privacy unavailable'));
    await render(h(Popup, { snap }));

    // Act
    await click(t.calendarExpand);
    const first = element('.toast').textContent;
    await click(t.privacyOn);
    const second = element('.toast').textContent;

    // Assert
    expect(first).toContain('calendar unavailable');
    expect(second).toContain('privacy unavailable');
});

it('offers a focus block from a free calendar and reports a launch failure', async () => {
    // Arrange
    const { api, snap } = await demo('lang=ru');
    snap.events = [];
    const create = vi.spyOn(api, 'openCreateMeeting').mockRejectedValue(new Error('not available'));
    const onError = vi.fn();
    await render(
        h(CommandPalette, { snap, now: new Date(), onEvent: vi.fn(), onClose: vi.fn(), onError }),
    );

    // Act
    await click('Забронировать Focus Time');

    // Assert
    expect(create.mock.calls[0][0]?.title).toBe('Focus Time');
    expect(onError).toHaveBeenCalledWith('not available');
});

it('lets the user choose a meeting instead of joining blindly during an overlap', async () => {
    // Arrange
    const { snap } = await demo();
    const active = {
        ...meeting,
        start: new Date(Date.now() - 60_000).toISOString(),
        end: new Date(Date.now() + 3_600_000).toISOString(),
        joinUrl: 'https://example.org/a',
    };
    snap.events = [
        active,
        { ...active, id: 'other', title: 'Other', joinUrl: 'https://example.org/b' },
    ];
    const onEvent = vi.fn();
    await render(
        h(CommandPalette, { snap, now: new Date(), onClose: vi.fn(), onError: vi.fn(), onEvent }),
    );

    // Act
    await act(async () => {
        element('.palette-option', 1).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await click(`${t.join}: Other`);

    // Assert
    expect(onEvent).toHaveBeenCalledExactlyOnceWith(snap.events[1]);
});

it.each(['en', 'ru'] as const)('handles stale and failed keyboard resizes in %s', async (lang) => {
    // Arrange
    const { api } = await demo(`lang=${lang}`);
    const save = vi.spyOn(api, 'rescheduleMeeting').mockRejectedValue(new Error('stale'));
    const event = { ...meeting, accountLabel: 'Work', changeKey: 'key', isOrganizer: true };
    const span = { start: Date.parse(event.start), end: Date.parse(event.end) + 900_000 };
    const close = vi.fn();
    await render(h(ReschedulePreview, { event, span, events: [event], lang, onClose: close }));

    // Act
    await press('dialog .primary');
    const error = element('[role=alert]').textContent;
    await act(async () => {
        element('dialog').dispatchEvent(new Event('cancel'));
    });

    // Assert
    expect(save).toHaveBeenCalledOnce();
    expect(error).toBe('stale');
    expect(close).toHaveBeenCalledOnce();
});
