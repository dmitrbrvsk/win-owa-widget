// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/calendar';
import { SearchResults } from '../src/renderer/meeting-search';
import { DEFAULT_LIMIT } from '../src/shared/search';

import { demo, element, press, tick } from './demoScreen';
import { click, key, meeting, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it('labels past, all-day, cancelled and declined matches, and reveals external hosts', async () => {
    // Arrange
    await demo();
    const onOpen = vi.fn();
    const onJoin = vi.fn();
    const results = Array.from({ length: DEFAULT_LIMIT }, (_, i) => ({
        ...meeting,
        id: String(i),
        location: 'Room',
        isCancelled: i === 1,
        isAllDay: i === 2,
        joinUrl: 'https://example.org/join',
        start: new Date(2027, 0, 10 + i, 10).toISOString(),
        end: new Date(2027, 0, 10 + i, 11).toISOString(),
    }));
    results[3].responseType = 'declined';

    // Act
    await render(
        h(SearchResults, {
            query: 'Review',
            results,
            now: new Date(),
            activeIndex: 1,
            t,
            lang: 'en',
            onOpen,
            onJoin,
        }),
    );
    await press('.sr-main');
    await press('.sr-join');

    // Assert
    expect(element('.sr-row.past').textContent).toContain(t.yesterday);
    expect(element('.sr-row.cancelled').textContent).toContain(t.cancelled);
    expect(element('.sr-row', 2).textContent).toContain(t.allDay);
    expect(element('.sr-row.declined')).toBeTruthy();
    expect(element('.join-host').textContent).toContain('example.org');
    expect(element('.sr-note').textContent).toBe(t.searchLimited(DEFAULT_LIMIT));
    expect(onOpen).toHaveBeenCalledWith(results[0]);
    expect(onJoin).toHaveBeenCalledWith(results[0]);
});

it('handles keyboard navigation, empty results and Escape inside advanced search', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Calendar, { snap }));
    const input = element<HTMLInputElement>('.search-input');

    // Act
    await typeText(input, 'xyz123');
    const none = document.body.textContent;
    await key(input, 'Enter');
    await key(input, 'Escape');
    await click('Advanced search');
    await key(input, 'Escape');
    await typeText(input, 'Design review');
    await key(input, 'ArrowUp');
    await key(input, 'ArrowDown');
    await key(input, 'Enter');
    const title = element('.calendar-inspector h2').textContent;

    // Assert
    expect(none).toContain(t.searchNothing);
    expect(title).toContain('Design review');
    expect(input.value).toBe('');
});

it('routes Ctrl+F and Ctrl+K and lets the user close the palette', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Calendar, { snap }));
    const shortcut = async (code: string) => {
        await act(async () => {
            window.dispatchEvent(new KeyboardEvent('keydown', { code, ctrlKey: true }));
        });
    };

    // Act
    await shortcut('KeyF');
    const focus = document.activeElement;
    await shortcut('KeyK');
    await shortcut('KeyF');
    const dialog = element('dialog').getAttribute('aria-label');
    await press('dialog .icon-btn');
    await click(t.hotkeyPalette);

    // Assert
    expect(focus).toBe(element('.search-input'));
    expect(dialog).toBe(t.hotkeyPalette);
    expect(element('dialog')).toBeTruthy();
});

it('keeps the last selection or join error until the person closes it', async () => {
    // Arrange
    const { api, snap } = await demo();
    vi.spyOn(api, 'getCalendarSelection').mockRejectedValue(new Error('stale selection'));
    vi.spyOn(api, 'openUrl').mockRejectedValue(new Error('link unavailable'));
    await render(h(Calendar, { snap }));

    // Act
    const stale = element('.toast').textContent;
    await press('.join-dot');
    const link = element('.toast').textContent;
    await tick(5100);
    const later = element('.toast').textContent;
    await press('.toast button');

    // Assert
    expect(stale).toBe('stale selection');
    expect(link).toBe('link unavailable');
    expect(later).toBe('link unavailable');
    expect(document.querySelector('.toast')).toBeNull();
});

it('expands both attendee lists and sends body and location links through the bridge', async () => {
    // Arrange
    const { api, snap } = await demo();
    const open = vi.spyOn(api, 'openUrl').mockResolvedValue(undefined);
    const people = (kind: 'required' | 'optional', length: number) =>
        Array.from({ length }, (_, i) => ({
            name: kind + i,
            email: `${kind + i}@example.org`,
            kind,
            response: 'accepted' as const,
        }));
    vi.spyOn(api, 'getDetails').mockResolvedValue({
        attendees: [...people('required', 7), ...people('optional', 8)],
        bodyText: 'Agenda https://example.org/body',
    });
    snap.events = [
        {
            ...meeting,
            accountLabel: 'Work',
            location: 'Room https://example.org/place',
            start: new Date().toISOString(),
            end: new Date(Date.now() + 3_600_000).toISOString(),
        },
    ];
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main');

    // Act
    const collapsed = document.querySelectorAll('.attendee').length;
    await click(t.showAll(7));
    await click(t.showAll(8));
    await press('a[href*="example.org/place"]');
    await press('a[href*="example.org/body"]');

    // Assert
    expect(collapsed).toBe(12);
    expect(document.querySelectorAll('.attendee')).toHaveLength(15);
    expect(open.mock.calls).toEqual([['https://example.org/place'], ['https://example.org/body']]);
    expect(document.body.textContent).toContain('Work');
});

it('allows cancelling reply modes without sending any mail', async () => {
    // Arrange
    const { api, snap } = await demo();
    const send = vi.spyOn(api, 'replyToMeeting');
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main', 1);

    // Act
    await click('Reply with a comment');
    const comment = document.querySelector('.reply-text');
    await press('.reply-head button');
    await click('Propose another time');
    const proposal = document.querySelector('.reply-text');
    await press('.reply-head button');

    // Assert
    expect(comment).toBeTruthy();
    expect(proposal).toBeTruthy();
    expect(document.querySelector('.reply-text')).toBeNull();
    expect(send).not.toHaveBeenCalled();
});

it('requires a second click before declining a conflicting invitation', async () => {
    // Arrange
    const { api, snap } = await demo();
    const respond = vi.spyOn(api, 'respond');
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main', 1);

    // Act
    await press('.conflict-row button');
    const before = respond.mock.calls.length;
    await press('.conflict-row .danger');
    await tick();

    // Assert
    expect(before).toBe(0);
    expect(respond).toHaveBeenCalledOnce();
    expect(respond.mock.calls[0][1]).toBe('decline');
});
