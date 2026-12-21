// @vitest-environment jsdom
import { act, createElement } from 'react';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/Popup';
import { PrivateCalendar } from '../src/renderer/PrivateCalendar';
import { MEETINGS_PER_PAGE } from '../src/shared/meetingPages';
import { type OwaApi } from '../src/shared/types';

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

it('routes toolbar clicks to the expected widget actions', async () => {
    await render(createElement(Popup, { snap: snapshot() }));
    await click(t.createMeeting);
    await click(t.findTime);
    await click(t.refresh);
    await click(t.settings);
    await click(t.privacyOn);
    await click(t.close);
    expect(api.openCreateMeeting).toHaveBeenCalledTimes(1);
    expect(api.openAvailability).toHaveBeenCalledTimes(1);
    expect(api.syncNow).toHaveBeenCalledTimes(1);
    expect(api.openSettings).toHaveBeenCalledTimes(1);
    expect(api.setPrivacyMode).toHaveBeenCalledExactlyOnceWith(true);
    expect(api.closeWindow).toHaveBeenCalledTimes(1);
});

it('searches only visible calendars, wraps arrow navigation and clears the query on Escape', async () => {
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
    await key(window, '/');
    const field = document.querySelector<HTMLInputElement>('[role=search] input')!;
    expect(document.activeElement).toBe(field);
    await typeText(field, 'review');
    const options = document.querySelectorAll('[role=option]');
    expect(options).toHaveLength(2);
    expect(document.body.textContent).not.toContain('Review hidden');
    await key(field, 'ArrowUp');
    expect(field.getAttribute('aria-activedescendant')).toBe(options[1].id);
    await key(field, 'ArrowDown');
    expect(field.getAttribute('aria-activedescendant')).toBe(options[0].id);
    await key(field, 'Escape');
    expect(document.querySelector('[role=search]')).toBeNull();
    await click(t.search);
    expect(document.querySelector<HTMLInputElement>('[role=search] input')?.value).toBe('');
});

it('resets the day and search when reopened from the tray and removes listeners on unmount', async () => {
    const snap = snapshot();
    snap.events = [meeting, tomorrow];
    await render(createElement(Popup, { snap }));
    await click(t.nextDay);
    expect(document.body.textContent).toContain(tomorrow.title);
    await click(t.search);
    const [reopen] = api.onPopupShown.mock.calls[0];
    await act(async () => reopen());
    expect(document.querySelector('[role=search]')).toBeNull();
    expect(document.body.textContent).not.toContain(tomorrow.title);
    expect(document.body.textContent).toContain(meeting.title);
    await render(null);
    for (const subscribe of [api.onPopupShown, api.onPaletteRequested, api.onOpenEvent]) {
        expect(subscribe.mock.results[0].value).toHaveBeenCalledTimes(1);
    }
});

it('redacts private details in both content and attributes, including overnight events', async () => {
    const snap = snapshot();
    snap.settings.privacyMode = true;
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
    const expectPrivateEvent = () => {
        expect(document.querySelector('[role=listitem]')?.textContent).toContain(t.privacyBusy);
        expect(document.body.innerHTML).not.toContain('Confidential');
    };
    expectPrivateEvent();
    await click(t.nextDay);
    expectPrivateEvent();
    await click(t.nextDay);
    expect(document.body.textContent).toContain(t.noMeetings);
});

it('resets private pagination after changing days', async () => {
    const snap = snapshot();
    snap.settings.privacyMode = true;
    snap.events = Array.from({ length: MEETINGS_PER_PAGE + 1 }, (_, i) => ({
        ...meeting,
        id: String(i),
    }));
    await render(createElement(PrivateCalendar, { snap }));
    await click(t.meetingNextPage);
    expect(document.querySelectorAll('[role=listitem]')).toHaveLength(1);
    expect(button(t.meetingNextPage).disabled).toBe(true);
    await click(t.nextDay);
    await click(t.prevDay);
    expect(document.querySelectorAll('[role=listitem]')).toHaveLength(MEETINGS_PER_PAGE);
    expect(button(t.meetingPreviousPage).disabled).toBe(true);
});

it('keeps details hidden if disabling privacy fails', async () => {
    const snap = snapshot();
    snap.settings.privacyMode = true;
    snap.events = [meeting];
    api.setPrivacyMode.mockRejectedValueOnce(new Error('Cannot save'));
    await render(createElement(PrivateCalendar, { snap }));
    await click(t.privacyOff);
    expect(api.setPrivacyMode).toHaveBeenCalledExactlyOnceWith(false);
    expect(document.querySelector('[role=alert]')?.textContent).toBe('Cannot save');
    expect(document.body.textContent).not.toContain(meeting.title);
});
