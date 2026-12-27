// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/calendar';

import { choose, demo, element, press } from './demoScreen';
import { button, click, key, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([
    ['Week', '.week-track', 7],
    ['Month', '.overview-date', 35],
] as const)('switches to %s and navigates to a selected date', async (label, selector, total) => {
    // Arrange
    const { snap } = await demo();
    await render(h(Calendar, { snap }));

    // Act
    await click(label);
    const shown = document.querySelectorAll(selector).length;
    await press('.overview-date', 2);
    const day = element<HTMLInputElement>('.calendar-date').value;
    await click('Today');

    // Assert
    expect(shown).toBe(total);
    expect(day).not.toBe('2027-01-11');
    expect(element<HTMLInputElement>('.calendar-date').value).toBe('2027-01-11');
    expect(document.querySelector('.timeline-meeting-main')).toBeTruthy();
});

it('remembers the selected scale and moves to the specified day', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Calendar, { snap }));

    // Act
    await choose('.calendar-scale select', 'large');
    await typeText(element<HTMLInputElement>('.calendar-date'), '2027-01-13');
    await click(t.prevDay);
    const yesterday = element<HTMLInputElement>('.calendar-date').value;
    await click(t.nextDay);

    // Assert
    expect(yesterday).toBe('2027-01-12');
    expect(element<HTMLInputElement>('.calendar-date').value).toBe('2027-01-13');
    expect(element<HTMLSelectElement>('.calendar-scale select').value).toBe('large');
});

it.each([
    [t.createMeeting, '#/create'],
    [t.findTime, '#/availability'],
    [t.settings, '#/settings'],
])('opens the destination for %s', async (label, hash) => {
    // Arrange
    const { snap } = await demo();
    await render(h(Calendar, { snap }));

    // Act
    await click(label);

    // Assert
    expect(location.hash).toBe(hash);
});

it.each(['openSettings', 'openAvailability', 'openCreateMeeting', 'setPrivacyMode'] as const)(
    'surfaces IPC errors from %s',
    async (method) => {
        // Arrange
        const { snap, api } = await demo();
        const labels = {
            openSettings: t.settings,
            openAvailability: t.findTime,
            openCreateMeeting: t.createMeeting,
            setPrivacyMode: t.privacyOn,
        };
        vi.spyOn(api, method).mockRejectedValue(new Error('offline'));
        await render(h(Calendar, { snap }));

        // Act
        await click(labels[method]);

        // Assert
        expect(element('.toast').textContent).toContain('offline');
    },
);

it('syncs a selected meeting with the day view and closes details with Escape', async () => {
    // Arrange
    const { snap, api } = await demo();
    const event = snap.events.find((e) => e.title.startsWith('Design review'))!;
    await render(h(Calendar, { snap }));

    // Act
    await act(async () => api.openCalendar({ eventId: event.id }));
    const shown = element('.calendar-inspector').textContent;
    await key(window, 'Escape');
    await act(async () => api.openCalendar({ day: '2027-01-15' }));

    // Assert
    expect(shown).toContain(event.title);
    expect(element('.calendar-inspector').textContent).not.toContain(event.title);
    expect(element<HTMLInputElement>('.calendar-date').value).toBe('2027-01-15');
});

it.each([
    ['the reply comment', t.replyWithComment, '.reply-text'],
    ['the command palette', t.hotkeyPalette, '.command-palette input'],
])('leaves the meeting card open when Escape belongs to %s', async (_, opener, field) => {
    // Arrange
    const { snap, api } = await demo();
    const event = snap.events.find((e) => !e.isOrganizer && !e.isCancelled && !e.isAllDay)!;
    await render(h(Calendar, { snap }));
    await act(async () => api.openCalendar({ eventId: event.id }));
    await click(opener);

    // Act
    await key(element(field), 'Escape');

    // Assert
    expect(element('.calendar-inspector').textContent).toContain(event.title);
});

it.each(['.reply-options input[type=checkbox]', '.calendar-date'])(
    'closes the meeting card with Escape from %s, which holds no text of the card',
    async (field) => {
        // Arrange
        const { snap, api } = await demo();
        const event = snap.events.find((e) => !e.isOrganizer && !e.isCancelled && !e.isAllDay)!;
        await render(h(Calendar, { snap }));
        await act(async () => api.openCalendar({ eventId: event.id }));

        // Act
        await key(element(field), 'Escape');

        // Assert
        expect(element('.calendar-inspector').textContent).not.toContain(event.title);
    },
);

it('reserves only selected focus slots and prevents duplicate submission', async () => {
    // Arrange
    const { snap, api } = await demo();
    await render(h(Calendar, { snap }));
    await click('Weekly Focus Time plan');

    // Act
    await choose('.planning-controls select', '3');
    await choose('.planning-controls select', '60', 1);
    await click('Find gaps');
    await press('.planning-slot input');
    await click('Create selected blocks');
    const next = await api.getSnapshot();
    const created = next.events.filter((e) => e.title === 'Focus Time');
    const { disabled } = button('Create selected blocks');
    await click(t.close);

    // Assert
    expect(created).toHaveLength(2);
    expect(Date.parse(created[0].end) - Date.parse(created[0].start)).toBe(3_600_000);
    expect(next.extraPreferences).toMatchObject({ focusCount: 3, focusMinutes: 60 });
    expect(disabled).toBe(true);
    expect(document.querySelector('.planning-dialog')).toBeNull();
});

it.each(['cancelled', 'failed'])('allows retrying a %s focus plan', async (status) => {
    // Arrange
    const { snap, api } = await demo();
    const save = vi.spyOn(api, 'reserveFocusPlan');
    if (status === 'failed') save.mockRejectedValueOnce(new Error('offline'));
    else save.mockResolvedValueOnce({ status: 'cancelled', created: 0, attempted: 0, total: 4 });
    await render(h(Calendar, { snap }));
    await click('Weekly Focus Time plan');
    await click('Find gaps');

    // Act
    await click('Create selected blocks');

    // Assert
    expect(element('.planning-dialog').textContent).toContain(
        status === 'failed' ? 'offline' : 'Creation cancelled',
    );
    expect(button('Create selected blocks').disabled).toBe(false);
});
