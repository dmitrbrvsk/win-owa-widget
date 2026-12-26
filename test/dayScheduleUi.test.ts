// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/popup';
import { PrivateCalendar } from '../src/renderer/private-calendar';

import { demo } from './demoScreen';
import { meeting, render, snapshot, t } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([true, false])(
    'shows cached entries without claiming availability (all day: %s)',
    async (isAllDay) => {
        // Arrange
        await demo();
        const snap = snapshot();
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
        await render(h(Popup, { snap }));

        // Assert
        expect(document.body.textContent).toContain(meeting.title);
        expect(document.body.textContent).not.toContain(t.noMeetings);
        expect(
            document.querySelector('.dayfree, .free-blk, .focus-card, .briefing-card'),
        ).toBeNull();
        if (isAllDay) expect(document.body.textContent).toContain(t.dayNotLoaded);
    },
);

it.each([
    ['popup', Popup],
    ['private calendar', PrivateCalendar],
] as const)('keeps a loaded empty day during refresh in %s', async (_name, View) => {
    // Arrange
    await demo();
    const snap = snapshot();
    const lastSuccess = new Date().toISOString();
    snap.sync = { phase: 'syncing' };
    snap.accounts = [
        {
            id: 'work',
            label: 'Work',
            color: '#123456',
            visible: true,
            phase: 'syncing',
            lastSuccess,
        },
    ];

    // Act
    await render(h(View, { snap }));

    // Assert
    expect(document.body.textContent).toContain(t.noMeetings);
    expect(document.body.textContent).not.toContain(t.dayNotLoaded);
    if (View === Popup) expect(document.querySelector('.free-blk')).not.toBeNull();
});

it('does not infer free time from a partial set of calendars', async () => {
    // Arrange
    await demo();
    const snap = snapshot();
    snap.sync = { phase: 'error', lastSuccess: new Date().toISOString() };
    snap.accounts = [
        { id: 'work', label: 'Work', color: '#123456', visible: true, ...snap.sync },
        { id: 'other', label: 'Other', color: '#987654', visible: true, phase: 'error' },
    ];

    // Act
    await render(h(Popup, { snap }));

    // Assert
    expect(document.body.textContent).toContain(t.dayNotLoaded);
    expect(document.querySelector('.dayfree, .free-blk, .briefing-card')).toBeNull();
});
