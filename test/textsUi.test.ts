// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/calendar';
import { ChangePanel } from '../src/renderer/change-panel';
import { PeopleChips } from '../src/renderer/frequent-chips';
import { Stats } from '../src/renderer/stats';
import { dateRange } from '../src/shared/format';
import { dict } from '../src/shared/i18n';

import { demo, press, tick } from './demoScreen';
import { render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([
    [new Date(2026, 11, 21), new Date(2026, 11, 27), '21–27 дек 2026'],
    [new Date(2026, 11, 28), new Date(2027, 0, 3), '28 дек 2026 – 3 янв 2027'],
])('writes a week the same way everywhere: %s', (start, end, text) => {
    expect(dateRange(start, end, 'ru')).toBe(text);
});

it('calls a month day without meetings free', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Calendar, { snap: { ...snap, events: [] } }));

    // Act
    await press('.calendar-modes button', 2);

    // Assert
    const tuesday = [...document.querySelectorAll('.overview-day:not(.outside)')].find((day) =>
        day.textContent.includes('Tue 12'),
    )!;
    expect(tuesday.querySelector('.hint')?.textContent).toBe('Free');
});

it('tells what will appear in an empty changes window', async () => {
    // Arrange
    const { snap } = await demo();

    // Act
    await render(h(ChangePanel, { snap: { ...snap, calendarChanges: [] } }));

    // Assert
    expect(document.body.textContent).toContain('moved or cancelled');
});

it('counts meetings and names the insights in Russian', async () => {
    // Arrange
    const { snap } = await demo('lang=ru');

    // Act
    await render(h(Stats, { snap }));
    await tick();

    // Assert
    expect(document.body.textContent).toContain('Аналитика встреч');
    expect(document.body.textContent).toContain('22Встречи');
    expect(document.body.textContent).toContain('+1 ч');
    expect(document.body.textContent).not.toContain('+60 мин');
});

it('tells two frequent people with one name apart by their address', async () => {
    // Arrange
    const people = [
        { name: 'Ivan Ivanov', email: 'ivan@example.org' },
        { name: 'Ivan Ivanov', email: 'i.ivanov@example.org' },
        { name: 'Alex', email: 'alex@example.org' },
    ];

    // Act
    await render(
        h(PeopleChips, { people, taken: new Set<string>(), t: dict('en'), onAdd: () => {} }),
    );
    const chips = Array.from(document.querySelectorAll('.quick-chip'), (chip) => chip.textContent);

    // Assert
    expect(chips).toEqual([
        'Ivan Ivanov · ivan@example.org',
        'Ivan Ivanov · i.ivanov@example.org',
        'Alex',
    ]);
});
