// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/calendar';
import { PrivateCalendar } from '../src/renderer/private-calendar';

import { demo, element, press, tick } from './demoScreen';
import { render, t } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

async function calendar() {
    const { snap } = await demo();
    await render(h(Calendar, { snap }));
    await tick();
}

it('keeps the day cards beside the day until a meeting is chosen', async () => {
    // Arrange
    await calendar();
    const beside = () =>
        document.querySelectorAll('.calendar-inspector :is(.briefing-card, .focus-card)').length;
    const above = document.querySelectorAll('.calendar-schedule .productivity-card').length;
    const idle = beside();

    // Act
    await press('.timeline-meeting-main');
    await tick();

    // Assert
    expect([above, idle, beside()]).toEqual([0, 2, 0]);
});

it('counts the meetings of the day by the same rule in the header and the briefing', async () => {
    // Arrange, Act
    await calendar();

    // Assert
    const header = element('.calendar-count').textContent.match(/\d+/)![0];
    expect(element('.briefing-summary-totals').textContent).toContain(`${header} meetings`);
});

it('opens the week at the current time', async () => {
    // Arrange
    const { snap } = await demo();
    vi.setSystemTime(new Date(2027, 0, 11, 15));
    await render(h(Calendar, { snap }));

    // Act
    await press('.calendar-modes button', 1);

    // Assert
    expect(element('.week-scroll').scrollTop).toBeGreaterThan(0);
});

it('opens the private day on the page of the meeting under way and marks it', async () => {
    // Arrange
    const { snap } = await demo();
    const at = (hour: number) => new Date(2027, 0, 11, hour).toISOString();
    const events = Array.from({ length: 30 }, (_, i) => ({
        ...snap.events.find((e) => !e.isAllDay)!,
        id: `m${i}`,
        start: at(i < 25 ? 7 : 9),
        end: at(i < 25 ? 8 : 10),
    }));
    vi.setSystemTime(new Date(2027, 0, 11, 9, 30));

    // Act
    await render(h(PrivateCalendar, { snap: { ...snap, events } }));

    // Assert
    expect(element('.private-event[aria-current=time]').getAttribute('aria-posinset')).toBe('26');
});

it('opens a week without meetings at the start of the workday', async () => {
    // Arrange
    const { snap } = await demo();
    snap.events = [];
    await render(h(Calendar, { snap }));
    await press('.calendar-modes button', 1);

    // Act
    await press(`.calendar-datebar button[title="${t.nextDay}"]`);

    // Assert
    expect(element('.week-scroll').scrollTop).toBe(0);
});

it('counts only the shown calendars in the briefing, as the header does', async () => {
    // Arrange
    const { snap } = await demo();
    const account = { color: '#123456', phase: 'ok' } as const;
    snap.accounts = [
        { ...account, id: 'shown', label: 'Work', visible: true },
        { ...account, id: 'hidden', label: 'Home', visible: false },
    ];
    snap.events = snap.events.map((event, i) => ({
        ...event,
        accountId: i % 2 ? 'hidden' : 'shown',
    }));

    // Act
    await render(h(Calendar, { snap }));
    await tick();

    // Assert
    const header = element('.calendar-count').textContent.match(/\d+/)![0];
    expect(element('.briefing-summary-totals').textContent).toContain(`${header} meetings`);
});
