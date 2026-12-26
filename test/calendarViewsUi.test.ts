// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/calendar';
import { DenseDayTimeline } from '../src/renderer/dense-day-timeline';
import { dict } from '../src/shared/i18n';
import { layoutDay } from '../src/shared/timeline';

import { demo, element, press, tick } from './demoScreen';
import { click, meeting, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it.each(['en', 'ru'] as const)(
    'opens an all-day private meeting from the weekly view in %s',
    async (lang) => {
        // Arrange
        const { snap } = await demo(`lang=${lang}`);
        const start = new Date(2027, 0, 11).toISOString();
        const end = new Date(2027, 0, 12).toISOString();
        snap.events = Array.from({ length: 4 }, (_, i) => ({
            ...meeting,
            id: String(i),
            title: `Private ${i}`,
            start,
            end,
            isPrivate: true,
            isAllDay: true,
        }));
        await render(h(Calendar, { snap }));

        // Act
        await press('.calendar-modes button', 1);
        const more = element('.week-head .btn').textContent;
        await press('.overview-event');
        const title = element('.calendar-inspector h2').textContent;

        // Assert
        expect(more).toContain('2');
        expect(title).toContain('Private');
        expect(document.body.textContent).toContain(
            lang === 'ru' ? 'Личное в Exchange' : 'Private in Exchange',
        );
    },
);

it('prevents dropping into a week that has not been loaded', async () => {
    // Arrange
    const { snap } = await demo('lang=ru');
    snap.demo = false;
    snap.sync = { phase: 'notConfigured' };
    await render(h(Calendar, { snap }));

    // Act
    await press('.calendar-modes button', 1);
    const unloaded = document.querySelectorAll('.week-track.unloaded').length;
    await press('.week-track button');

    // Assert
    expect(unloaded).toBeGreaterThan(0);
    expect(element('.calendar-inspector h2').textContent).toBeTruthy();
});

it.each([true, false])(
    'keeps dense day rows selectable with and without a current marker (%s)',
    async (active) => {
        // Arrange
        const { snap } = await demo();
        const blocks = layoutDay(snap.events, new Date());
        const onOpen = vi.fn();

        // Act
        await render(
            h(DenseDayTimeline, {
                blocks,
                nowMin: active ? 720 : undefined,
                noted: new Set<string>(),
                lang: 'en',
                t,
                selectedId: active ? blocks[0].event.id : null,
                onOpen,
                onJoin: vi.fn(),
            }),
        );
        await press('.dense-day-rows button');

        // Assert
        expect(onOpen).toHaveBeenCalledWith(blocks[0].event);
        expect(element('.dense-day-hint').textContent).toBe(t.timelineDenseDay);
    },
);

it.each(['en', 'ru'] as const)(
    'renders an organizer occurrence even if details and edit fail (%s)',
    async (lang) => {
        // Arrange
        const { api, snap } = await demo(`lang=${lang}`);
        const original = snap.events.find((e) => e.isOrganizer && !e.isAllDay)!;
        snap.events = [
            {
                ...original,
                isRecurring: true,
                platform: 'generic',
                joinUrl: 'https://example.org/call',
            },
        ];
        vi.spyOn(api, 'getDetails').mockRejectedValue(new Error('offline'));
        vi.spyOn(api, 'openEditMeeting').mockRejectedValue(new Error('stale'));
        vi.spyOn(api, 'cancelMeeting').mockResolvedValue({ status: 'cancelled' });
        await render(h(Calendar, { snap }));
        await press('.timeline-meeting-main');

        // Act
        await click(lang === 'ru' ? 'Изменить этот повтор' : 'Edit this occurrence');
        const error = element('.toast').textContent;
        await click(dict(lang).cancelMeeting);

        // Assert
        expect(error).toBe('stale');
        expect(element('.toast').textContent).toBe(dict(lang).cancelMeetingNote);
        expect(element('.detail').textContent).toContain('example.org');
    },
);

it.each(['ru', 'en'] as const)(
    'accounts for directory failures during advanced search in %s',
    async (lang) => {
        // Arrange
        const { snap, api } = await demo(`lang=${lang}`);
        vi.spyOn(api, 'getAttendeesForSearch').mockRejectedValue(new Error('offline'));
        await render(h(Calendar, { snap }));
        await press('.calendar-search-toggle');
        await tick();

        // Act
        await typeText(element<HTMLInputElement>('.advanced-search input', 2), 'missing');
        await press('.advanced-search button[type=submit]');

        // Assert
        expect(element('.advanced-search').textContent).toContain(
            lang === 'ru' ? 'Ничего не найдено' : 'No matches',
        );
        expect(element('.advanced-search-status').textContent).toContain(
            String(Math.min(30, snap.events.length)),
        );
    },
);

it.each([true, false])(
    'keeps cached meetings without offering unverified gaps (all day: %s)',
    async (isAllDay) => {
        // Arrange
        const { snap } = await demo();
        snap.demo = false;
        snap.sync = { phase: 'error', error: 'Offline' };
        snap.events = [
            isAllDay
                ? {
                      ...meeting,
                      isAllDay,
                      start: new Date(2027, 0, 11).toISOString(),
                      end: new Date(2027, 0, 12).toISOString(),
                  }
                : meeting,
        ];

        // Act
        await render(h(Calendar, { snap }));

        // Assert
        expect(element('.calendar-schedule').textContent).toContain(meeting.title);
        expect(document.querySelector('.dayfree, .free-blk, .focus-card')).toBeNull();
        if (isAllDay) expect(document.body.textContent).toContain(t.dayNotLoaded);
    },
);
