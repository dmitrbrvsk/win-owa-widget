// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/Calendar';

import { choose, demo, element, press, tick } from './demoScreen';
import { click, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

async function invite() {
    const { api, snap } = await demo();
    const event = snap.events.find((e) => e.title.startsWith('Design review'))!;
    event.isRecurring = true;
    event.seriesId = 'series';
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main', 1);
    await tick();
    return { api, event };
}
it('defaults to this occurrence, lets the attendee answer a whole series silently and hides outgoing messages', async () => {
    const { api, event } = await invite();
    const respond = vi.spyOn(api, 'respond');
    expect(element<HTMLSelectElement>('[aria-label="Reply to"]').value).toBe('occurrence');
    await choose('[aria-label="Reply to"]', 'series');
    await press('[aria-label="Notify organizer"]');
    expect(document.body.textContent).not.toContain(t.replyWithComment);
    await press('.rsvp button');
    expect(respond).toHaveBeenCalledWith(event.id, 'accept', { series: true, notify: false });
});
it('keeps the series selection when sending a comment', async () => {
    const { api, event } = await invite();
    const reply = vi.spyOn(api, 'replyToMeeting');
    await choose('[aria-label="Reply to"]', 'series');
    await click(t.replyWithComment);
    await typeText(element<HTMLTextAreaElement>('.reply-text'), 'All weeks');
    await click(t.replySend);
    expect(reply).toHaveBeenCalledWith(
        expect.objectContaining({ eventId: event.id, series: true, comment: 'All weeks' }),
    );
});

it('prevents a second one-click series answer while the comment editor is active', async () => {
    const { api } = await invite();
    const respond = vi.spyOn(api, 'respond');
    await choose('[aria-label="Reply to"]', 'series');
    await click(t.replyWithComment);
    await press('.rsvp button');
    expect(respond).not.toHaveBeenCalled();
    await press('.reply-panel .reply-head button');
    await press('.rsvp button');
    expect(respond).toHaveBeenCalledTimes(1);
});
