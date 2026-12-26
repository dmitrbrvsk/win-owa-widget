// @vitest-environment jsdom
import { act, createElement } from 'react';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/popup';
import { PrivateCalendar } from '../src/renderer/private-calendar';
import { MEETINGS_PER_PAGE } from '../src/shared/meeting-pages';
import { type OwaApi, type Snapshot } from '../src/shared/types';

import { button, click, key, meeting, render, snapshot, t, typeText } from './uiWidget';

const api = vi.hoisted(() => ({
    onPopupShown: vi.fn<OwaApi['onPopupShown']>(),
    onPaletteRequested: vi.fn<OwaApi['onPaletteRequested']>(),
    onOpenEvent: vi.fn<OwaApi['onOpenEvent']>(),
    setPrivacyMode: vi.fn<OwaApi['setPrivacyMode']>(),
    openCreateMeeting: vi.fn<OwaApi['openCreateMeeting']>(),
    syncNow: vi.fn<OwaApi['syncNow']>(),
    openAvailability: vi.fn<OwaApi['openAvailability']>(),
    openSettings: vi.fn<OwaApi['openSettings']>(),
    closeWindow: vi.fn<OwaApi['closeWindow']>(),
}));
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

// jsdom does not implement layout or scrolling.
if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    afterAll(() => {
        Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    });
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
        'ResizeObserver',
        class {
            observe = vi.fn();
            disconnect = vi.fn();
        },
    );
    vi.setSystemTime(new Date('2027-01-11T09:00:00+03:00'));
    api.onPopupShown.mockReturnValue(vi.fn());
    api.onPaletteRequested.mockReturnValue(vi.fn());
    api.onOpenEvent.mockReturnValue(vi.fn());
    api.setPrivacyMode.mockResolvedValue(undefined);
});

const tomorrow = {
    ...meeting,
    id: 'second',
    title: 'Review tomorrow',
    start: '2027-01-12T10:00:00+03:00',
    end: '2027-01-12T11:00:00+03:00',
};

it.each([
    ['the server is not set up', { phase: 'notConfigured' }],
    ['the first sync failed', { phase: 'error', error: 'offline' }],
] as const)('does not call the day free when %s', async (_name, sync) => {
    // Act
    await render(createElement(Popup, { snap: { ...snapshot(), sync } }));

    // Assert
    expect(document.body.textContent).toContain(t.dayNotLoaded);
    expect(document.body.textContent).not.toContain(t.noMeetings);
    expect(document.querySelector('.dayfree')).toBeNull();
});

it('calls a day free only inside the synchronized range', async () => {
    // Arrange
    const synced = (days: number): Snapshot => ({
        ...snapshot(),
        sync: { phase: 'ok', lastSuccess: new Date(Date.now() - days * 86_400_000).toISOString() },
    });

    // Act
    await render(createElement(Popup, { snap: synced(0) }));
    const fresh = document.body.textContent;
    await render(createElement(Popup, { snap: synced(40) }));
    const stale = document.body.textContent;

    // Assert
    expect(fresh).toContain(t.noMeetings);
    expect(stale).toContain(t.dayNotLoaded);
    expect(stale).not.toContain(t.noMeetings);
});

it('routes toolbar clicks to the expected widget actions', async () => {
    // Arrange
    await render(createElement(Popup, { snap: snapshot() }));

    // Act
    await click(t.createMeeting);
    await click(t.findTime);
    await click(t.refresh);
    await click(t.settings);
    await click(t.privacyOn);
    await click(t.close);

    // Assert
    expect(api.openCreateMeeting).toHaveBeenCalledTimes(1);
    expect(api.openAvailability).toHaveBeenCalledTimes(1);
    expect(api.syncNow).toHaveBeenCalledTimes(1);
    expect(api.openSettings).toHaveBeenCalledTimes(1);
    expect(api.setPrivacyMode).toHaveBeenCalledExactlyOnceWith(true);
    expect(api.closeWindow).toHaveBeenCalledTimes(1);
});

it('searches only visible calendars, wraps arrow navigation and clears the query on Escape', async () => {
    // Arrange
    const snap = snapshot();
    snap.accounts = [
        { id: 'work', label: 'Work', visible: true, color: '#123456', phase: 'ok' },
        { id: 'home', label: 'Home', visible: false, color: '#654321', phase: 'ok' },
    ];
    snap.events = [
        meeting,
        tomorrow,
        { ...meeting, id: 'hidden', accountId: 'home', title: 'Review hidden' },
    ];
    await render(createElement(Popup, { snap }));

    // Act
    await key(window, '/');
    const field = document.querySelector<HTMLInputElement>('[role=search] input')!;
    const focus = document.activeElement;
    await typeText(field, 'review');
    const options = document.querySelectorAll('[role=option]');
    const results = document.body.textContent;
    await key(field, 'ArrowUp');
    const previous = field.getAttribute('aria-activedescendant');
    await key(field, 'ArrowDown');
    const next = field.getAttribute('aria-activedescendant');
    await key(field, 'Escape');
    const closed = document.querySelector('[role=search]');
    await click(t.search);

    // Assert
    expect(focus).toBe(field);
    expect(options).toHaveLength(2);
    expect(results).not.toContain('Review hidden');
    expect(previous).toBe(options[1].id);
    expect(next).toBe(options[0].id);
    expect(closed).toBeNull();
    expect(document.querySelector<HTMLInputElement>('[role=search] input')?.value).toBe('');
});

it('resets the day and search when reopened from the tray and removes listeners on unmount', async () => {
    // Arrange
    const snap = snapshot();
    snap.events = [meeting, tomorrow];
    await render(createElement(Popup, { snap }));

    // Act
    await click(t.nextDay);
    const nextText = document.body.textContent;
    await click(t.search);
    const [reopen] = api.onPopupShown.mock.calls[0];
    await act(async () => reopen());
    const search = document.querySelector('[role=search]');
    const todayText = document.body.textContent;
    await render(null);

    // Assert
    expect(nextText).toContain(tomorrow.title);
    expect(search).toBeNull();
    expect(todayText).not.toContain(tomorrow.title);
    expect(todayText).toContain(meeting.title);
    for (const subscribe of [api.onPopupShown, api.onPaletteRequested, api.onOpenEvent]) {
        expect(subscribe.mock.results[0].value).toHaveBeenCalledTimes(1);
    }
});

it('redacts private details in both content and attributes, including overnight events', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.privacyMode = true;
    snap.sync = { phase: 'ok', lastSuccess: new Date().toISOString() };
    snap.events = [
        {
            ...meeting,
            title: 'Confidential title',
            organizer: 'Confidential name',
            location: 'Confidential room',
            bodyPreview: 'Confidential agenda',
            joinUrl: 'https://example.org/Confidential',
            start: '2027-01-11T23:30:00+03:00',
            end: '2027-01-12T00:30:00+03:00',
        },
    ];
    await render(createElement(PrivateCalendar, { snap }));

    // Act
    const readDay = () => ({
        text: document.querySelector('[role=listitem]')?.textContent,
        html: document.body.innerHTML,
    });
    const first = readDay();
    await click(t.nextDay);
    const second = readDay();
    await click(t.nextDay);

    // Assert
    for (const day of [first, second]) {
        expect(day.text).toContain(t.privacyBusy);
        expect(day.html).not.toContain('Confidential');
    }
    expect(document.body.textContent).toContain(t.noMeetings);
});

it('resets private pagination after changing days', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.privacyMode = true;
    snap.events = Array.from({ length: MEETINGS_PER_PAGE + 1 }, (_, i) => ({
        ...meeting,
        id: String(i),
    }));
    await render(createElement(PrivateCalendar, { snap }));

    // Act
    await click(t.meetingNextPage);
    const lastPage = document.querySelectorAll('[role=listitem]');
    const nextDisabled = button(t.meetingNextPage).disabled;
    await click(t.nextDay);
    await click(t.prevDay);

    // Assert
    expect(lastPage).toHaveLength(1);
    expect(nextDisabled).toBe(true);
    expect(document.querySelectorAll('[role=listitem]')).toHaveLength(MEETINGS_PER_PAGE);
    expect(button(t.meetingPreviousPage).disabled).toBe(true);
});

it('keeps details hidden if disabling privacy fails', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.privacyMode = true;
    snap.events = [meeting];
    api.setPrivacyMode.mockRejectedValueOnce(new Error('Cannot save'));
    await render(createElement(PrivateCalendar, { snap }));

    // Act
    await click(t.privacyOff);

    // Assert
    expect(api.setPrivacyMode).toHaveBeenCalledExactlyOnceWith(false);
    expect(document.querySelector('[role=alert]')?.textContent).toBe('Cannot save');
    expect(document.body.textContent).not.toContain(meeting.title);
});

it('replaces the live banner at the last end time and jumps to the next visible day without opening a card', async () => {
    vi.setSystemTime(new Date('2027-01-11T10:59:50+03:00'));
    const snap = snapshot();
    snap.accounts = [
        { id: 'work', label: 'Work', visible: true, color: '#123456', phase: 'ok' },
        { id: 'other', label: 'Other', visible: false, color: '#123456', phase: 'ok' },
    ];
    snap.events = [
        meeting,
        tomorrow,
        { ...meeting, id: 'hidden', accountId: 'other', end: '2027-01-11T16:00:00+03:00' },
    ];
    await render(createElement(Popup, { snap }));
    expect(document.body.textContent).not.toContain('Meetings finished for today');
    await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(document.body.textContent).toContain('Meetings finished for today');
    const description = button('Go to next meeting day')
        .getAttribute('aria-describedby')
        ?.split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join(' ');
    expect(description).toMatch(/Review tomorrow.*12 Jan.*10:00/);
    expect(button('Go to next meeting day').textContent).toMatch(/12 Jan.*10:00/);
    await click('Go to next meeting day');
    expect(document.querySelector('.datenav .title')?.textContent).toContain('Tomorrow');
    expect(document.body.textContent).toContain(tomorrow.title);
    expect(document.body.textContent).not.toContain('Meetings finished for today');
});

it('explains the end of the loaded calendar in Russian and hides the wrap-up on another day', async () => {
    vi.setSystemTime(new Date('2027-01-11T19:00:00+03:00'));
    const snap = snapshot();
    snap.settings.language = 'ru';
    snap.events = [meeting];
    await render(createElement(Popup, { snap }));
    expect(document.body.textContent).toContain('В загруженном календаре больше нет встреч');
    await act(async () =>
        document.querySelector<HTMLButtonElement>('.datenav button:last-child')!.click(),
    );
    expect(document.body.textContent).not.toContain('Все встречи на сегодня завершены');
});
