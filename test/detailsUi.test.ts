// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/calendar';

import { choose, demo, element, press, tick } from './demoScreen';
import { click, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

async function review(index = 1) {
    const { snap, api } = await demo();
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main', index);
    await tick();
    const event = snap.events.find((e) =>
        e.title.startsWith(index === 1 ? 'Design review' : 'Interview:'),
    )!;
    return { snap, api, event, account: snap.participantGroups.account };
}
it.each([
    ['accept', 'accepted'],
    ['tentative', 'tentative'],
    ['decline', 'declined'],
] as const)('updates the calendar response on %s', async (action, expected) => {
    // Arrange
    const { event, api } = await review();
    const respond = vi.spyOn(api, 'respond');

    // Act
    const index = ['accept', 'tentative', 'decline'].indexOf(action);
    await press('.rsvp button', index);
    if (action === 'decline') await press('.rsvp button', index);
    const next = await api.getSnapshot();

    // Assert
    expect(respond).toHaveBeenCalledWith(event.id, action);
    expect(next.events.find((e) => e.id === event.id)?.responseType).toBe(expected);
});

it('writes to the people of a meeting when mail is on', async () => {
    const { snap, api } = await demo('lang=en&mail=1');
    const open = vi.spyOn(api, 'openMail').mockResolvedValue();
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main', 1);
    await tick();

    await click('Write to participants');

    const letter = open.mock.calls[0][0]?.compose;
    expect(letter?.subject).toContain('Design review');
    expect(letter?.to.length).toBeGreaterThan(0);
});

it('offers no letter while mail is off', async () => {
    await review();

    expect(document.body.textContent).not.toContain('Write to participants');
});

it('asks a second time before it declines, and forgets an unconfirmed press', async () => {
    // Arrange
    const { api } = await review();
    const respond = vi.spyOn(api, 'respond');

    // Act
    await press('.rsvp button', 2);
    const armed = element('.rsvp button', 2).textContent;
    await tick(4000);
    const disarmed = element('.rsvp button', 2).textContent;
    await press('.rsvp button', 2);

    // Assert
    expect([armed, disarmed]).toEqual([t.declineSure, t.decline]);
    expect(respond).not.toHaveBeenCalled();
});

it('puts the answer above the material to read and keeps preparation folded', async () => {
    // Arrange, Act
    await review();
    const preparation = element<HTMLDetailsElement>('.preparation-card');

    // Assert
    expect(element('.rsvp').compareDocumentPosition(preparation)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(preparation.open).toBe(false);
});

it('copies the URL and meeting summary, then opens the meeting link', async () => {
    // Arrange
    const { api, event } = await review();
    const copy = vi.spyOn(api, 'copyText');
    const open = vi.spyOn(api, 'openUrl').mockResolvedValue(undefined);

    // Act
    await click('Copy link');
    await click('Copy title, time and link');
    await press('.calendar-inspector .primary');
    await tick(3500);

    // Assert
    expect(copy.mock.calls[0][0]).toContain('https://teams.microsoft.com/');
    expect(copy.mock.calls[1][0]).toContain(event.title);
    expect(open).toHaveBeenCalledWith(copy.mock.calls[0][0]);
});

it('puts the recurrence mark on its own line, without a separator', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Calendar, { snap }));

    // Act
    await press('.timeline-meeting-main');
    await tick();

    // Assert
    expect(element('.facts .recurrence').textContent.trim()).toBe(t.recurring);
});

it('persists and removes a pinned preparation link', async () => {
    // Arrange
    const { api, event, account } = await review();
    const url = 'https://example.org/plan';
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    // Act
    await press('.preparation-card > summary');
    await tick();
    await click('Refresh preparation');
    await typeText(element<HTMLInputElement>('.preparation-link-editor input'), 'Plan');
    await typeText(element<HTMLInputElement>('.preparation-link-editor input', 1), url);
    await click('Pin link');
    const pinned = await api.getMeetingExtras(account, event.id);
    await click('Plan');
    await click('Unpin link');
    const final = await api.getMeetingExtras(account, event.id);

    // Assert
    expect(pinned.links).toEqual([{ title: 'Plan', url }]);
    expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer');
    expect(final.links ?? []).toEqual([]);
});

it('keeps task edits, color and local category together', async () => {
    // Arrange
    const { api, event, account } = await review();
    const original = await api.getMeetingExtras(account, event.id);

    // Act
    await press('.extra-options input');
    await press('.extra-options input', 1);
    await typeText(element<HTMLInputElement>('.extra-field input'), 'Follow-up');
    await choose('.extra-field select', 'orange');
    await press('.extra-task input');
    await press('.extra-task button', 1);
    await typeText(element<HTMLInputElement>('.extra-task-entry input'), 'Book demo');
    await click('Add task');
    await click('Save locally');
    const saved = await api.getMeetingExtras(account, event.id);

    // Assert
    expect(saved).toMatchObject({
        favorite: !original.favorite,
        important: !original.important,
        category: 'Follow-up',
        color: 'orange',
    });
    expect(saved.tasks).toHaveLength(2);
    expect(saved.tasks[0].done).toBe(!original.tasks[0].done);
    expect(saved.tasks[1].text).toBe('Book demo');
});

it('prepares an editable duplicate without changing the original', async () => {
    // Arrange
    const { api, event } = await review();

    // Act
    await click('Duplicate meeting');
    const draft = await api.getCreatePrefill();

    // Assert
    expect(location.hash).toBe('#/create');
    expect(JSON.stringify(draft)).toContain(event.title);
    expect(draft?.editId).toBeUndefined();
});

it('suggests alternative times without automatically accepting the invitation', async () => {
    // Arrange
    const { api, event } = await review();
    const reply = vi.spyOn(api, 'replyToMeeting');

    // Act
    await click('Find other times');
    await tick();
    await click('Tentative · suggest times…');

    // Assert
    expect(reply.mock.calls[0][0]).toMatchObject({ eventId: event.id, action: 'tentative' });
    expect(reply.mock.calls[0][0].comment).toContain('Suggested times');
});

it('opens an organizer draft with a shorter time range', async () => {
    // Arrange
    const { api, snap } = await demo();
    const event = snap.events.find((e) => e.title.startsWith('Interview:'))!;
    snap.events = [
        event,
        {
            ...event,
            id: 'blocker',
            title: 'Late conflict',
            isOrganizer: false,
            responseType: 'accepted',
            start: new Date(Date.parse(event.end) - 600_000).toISOString(),
        },
    ];
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main');
    const edit = vi.spyOn(api, 'openEditMeeting');

    // Act
    await click('Shorten by 15 min');
    const draft = await api.getCreatePrefill();

    // Assert
    expect(edit.mock.calls[0][0]).toBe(event.id);
    expect(Date.parse(edit.mock.calls[0][1]!.end)).toBe(Date.parse(event.end) - 900_000);
    expect(draft?.editId).toBeTruthy();
});

it('routes organizer actions to edit and cancellation', async () => {
    // Arrange
    const { api, event } = await review(4);
    const edit = vi.spyOn(api, 'openEditMeeting');
    const cancel = vi.spyOn(api, 'cancelMeeting');

    // Act
    await click(t.editMeeting);
    await click(t.cancelMeeting);

    // Assert
    expect(edit).toHaveBeenCalledWith(event.id);
    expect(cancel).toHaveBeenCalledWith(event.id);
});

it('filters by organizer and checks attendees only for matching meetings', async () => {
    // Arrange
    const { snap, api } = await demo();
    const event = snap.events.find((e) => e.title.startsWith('Design review'))!;
    const person = (await api.getAttendeesForSearch(event.id))[0];
    const fetch = vi.spyOn(api, 'getAttendeesForSearch');
    await render(h(Calendar, { snap }));
    await click('Advanced search');

    // Act
    await typeText(element<HTMLInputElement>('.advanced-search input'), event.organizer!);
    await press('.advanced-search button[type=submit]');
    const local = fetch.mock.calls.length;
    await typeText(element<HTMLInputElement>('.advanced-search input', 2), person.name);
    await press('.advanced-search button[type=submit]');
    const hits = element('.advanced-search').textContent;
    await press('.advanced-search .extra-favorite');

    // Assert
    expect(local).toBe(0);
    expect(fetch).toHaveBeenCalledWith(event.id);
    expect(hits).toContain(event.title);
    expect(element('.calendar-inspector').textContent).toContain(event.title);
});
