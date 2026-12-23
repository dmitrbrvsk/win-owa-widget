// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

import { activeMeetings, nextMeetingGroup } from '../src/shared/events';

import { demo, tick } from './demoScreen';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true }));
const channel = 'owa-widget-landing';
const original = Object.getOwnPropertyDescriptor(window, 'parent')!;
const originalLang = document.documentElement.lang;
afterEach(() => {
    Object.defineProperty(window, 'parent', original);
    document.documentElement.lang = originalLang;
    delete document.documentElement.dataset.landing;
});
async function embedded() {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const parent = frame.contentWindow!;
    const post = vi.spyOn(parent, 'postMessage').mockImplementation(() => {});
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const { api, snap } = await demo('lang=ru');
    frame.remove();
    const send = async (data: unknown, source: Window = parent) => {
        window.dispatchEvent(new MessageEvent('message', { source, data }));
        await tick(1);
    };
    return { api, snap, post, send };
}

it('sends the demo review start to the landing countdown without meeting details', async () => {
    const { snap, post } = await embedded();
    const review = snap.events.find((event) => event.title.includes('Дизайн-ревью'));
    expect(activeMeetings(snap.events, new Date())).toEqual([]);
    expect(nextMeetingGroup(snap.events, new Date())).toEqual([review]);
    expect(review?.start).toBe(new Date(Date.now() + 12 * 60_000).toISOString());
    expect(post).toHaveBeenCalledWith({ channel, type: 'review', value: review?.start }, '*');
});

it('acknowledges demo links without opening a new tab or sharing URLs', async () => {
    const { api, snap, post } = await embedded();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await api.openUrl(snap.events.find((event) => event.joinUrl)!.joinUrl!);
    expect(post).toHaveBeenCalledWith({ channel, type: 'status', value: 'join' }, '*');
    await api.openUrl('https://example.com');
    expect(post).toHaveBeenCalledWith({ channel, type: 'status', value: 'link' }, '*');
    expect(open).not.toHaveBeenCalled();
});

it.each([
    ['workday', 'calendar'],
    ['meeting', 'calendar'],
    ['recurrence', 'calendar'],
    ['availability', 'availability'],
    ['template', 'create'],
    ['reminders', 'settings'],
    ['mini', 'mini'],
    ['stats', 'stats'],
])('opens the embedded %s scenario from its parent', async (value, route) => {
    // Arrange
    const { api, snap, post, send } = await embedded();
    await api.setPrivacyMode(true);

    // Act
    await send({ channel, type: 'scenario', value });
    const next = await api.getSnapshot();
    const selected = await api.getCalendarSelection();

    // Assert
    expect(post).toHaveBeenCalledWith({ channel, type: 'route', value: 'popup' }, '*');
    expect(next.settings.privacyMode).toBe(false);
    expect(location.hash).toBe(`#/${route}`);
    if (value === 'meeting' || value === 'recurrence')
        expect(snap.events.map((e) => e.id)).toContain(selected?.eventId);
});

it('ignores commands from unrelated windows, channels and malformed preferences', async () => {
    // Arrange
    const { api, send } = await embedded();
    const save = vi.fn();
    api.onSnapshot(save);
    const command = { channel, type: 'scenario', value: 'stats' };

    // Act
    await send(command, window);
    await send({ ...command, channel: 'foreign' });
    await send({ ...command, value: 'unknown' });
    await send(null);
    await send(3);
    await send({});
    const invalid = [
        null,
        1,
        {},
        { theme: 'dark' },
        { theme: 'purple', language: 'en' },
        { theme: 'light', language: 'fr' },
    ];
    await Promise.all(invalid.map(async (value) => send({ channel, type: 'preferences', value })));

    // Assert
    expect(save).not.toHaveBeenCalled();
    expect(location.hash).toBe('');
});

it('updates localized preferences once and accepts older theme messages', async () => {
    // Arrange
    const { api, send, post } = await embedded();
    const save = vi.fn();
    api.onSnapshot(save);
    const message = { channel, type: 'preferences', value: { theme: 'dark', language: 'en' } };

    // Act
    await send(message);
    await send(message);
    await send({ channel, type: 'theme', value: 'light' });
    const next = await api.getSnapshot();
    await api.closeWindow();

    // Assert
    expect(save).toHaveBeenCalledTimes(2);
    expect(next.settings).toMatchObject({ theme: 'light', language: 'en' });
    expect(document.documentElement.lang).toBe('en');
    expect(post).toHaveBeenCalledWith({ channel, type: 'language', value: 'en' }, '*');
    expect(post).toHaveBeenCalledWith({ channel, type: 'close', value: undefined }, '*');
});

it('redacts private events and resets privacy on returning to the landing page', async () => {
    // Arrange
    const { api, snap, send } = await embedded();
    const event = snap.events[0];
    await api.setNote(event.id, 'test note');

    // Act
    await send('owa-widget-landing-privacy');
    const privateView = await api.getSnapshot();
    const people = await api.getAttendeesForSearch(event.id);
    await send('owa-widget-landing-home');
    const home = await api.getSnapshot();

    // Assert
    expect(privateView.events[0].title).not.toBe(event.title);
    expect(privateView.noteIds).toEqual([]);
    expect(people).toEqual([]);
    expect(home.settings.privacyMode).toBe(false);
    expect(home.noteIds).toContain(event.id);
    expect(location.hash).toBe('#/popup');
});
