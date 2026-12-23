// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/Calendar';

import { demo, press, tick } from './demoScreen';
import { click, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it('marks files in the timeline and previews, saves one or saves all from the card', async () => {
    const { api, snap } = await demo();
    const event = snap.events.find((e) => e.title.startsWith('Design review'))!;
    event.hasAttachments = true;
    const file = { id: 'a', name: 'Plan.txt', size: 4, contentType: 'text/plain' };
    vi.spyOn(api, 'getDetails').mockResolvedValue({
        attendees: [],
        attachments: [file, { ...file, id: 'b', name: 'Minutes.txt' }],
    });
    await render(h(Calendar, { snap }));
    expect(
        document.querySelector('.timeline-meeting-main [aria-label="Attachments"]'),
    ).toBeTruthy();
    const action = vi
        .spyOn(api, 'meetingFiles')
        .mockResolvedValueOnce({ text: 'Plan' })
        .mockResolvedValue({ saved: 1 });
    await press('.timeline-meeting-main', 1);
    await tick();
    await click('Preview Plan.txt');
    expect(document.body.textContent).toContain('Plan');
    expect(document.querySelector('pre')?.textContent).toBe('Plan');
    await click('Save Plan.txt');
    await click('Save all');
    expect(action.mock.calls).toEqual([
        [event.id, 'preview', 'a'],
        [event.id, 'save', 'a'],
        [event.id, 'all', undefined],
    ]);
});

it('shows image previews, collapses them, reports partial saves and explains unavailable previews', async () => {
    const { api, snap } = await demo();
    vi.spyOn(api, 'meetingFiles')
        .mockResolvedValueOnce({ image: 'data:image/png;base64,QQ==' })
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({ saved: 1, failed: 1 })
        .mockRejectedValueOnce(new Error('Offline'));
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main', 1);
    await tick();
    await click('Preview Review.txt');
    expect(document.querySelector('.meeting-files img')?.getAttribute('alt')).toBe('Review.txt');
    await click('Preview Review.txt');
    expect(document.querySelector('.meeting-files img')).toBeNull();
    await click('Preview Checklist.csv');
    expect(document.body.textContent).toContain('Save the file to view it');
    await click('Save all');
    expect(document.body.textContent).toContain('Failed — 1');
    await click('Save Review.txt');
    expect(document.body.textContent).toContain('Offline');
});

it('drops attachments and rich text when the next version fails to load', async () => {
    const { api, snap } = await demo();
    const event = snap.events.find((e) => e.title.startsWith('Design review'))!;
    const details = vi.spyOn(api, 'getDetails');
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main', 1);
    await tick();
    expect(document.querySelector('.agenda-view')).toBeTruthy();
    await click('Preview Review.txt');
    expect(document.querySelector('.meeting-files pre')).toBeTruthy();
    details.mockRejectedValueOnce(new Error('offline'));
    const next = {
        ...snap,
        events: snap.events.map((e) => (e.id === event.id ? { ...e, changeKey: 'changed' } : e)),
    };
    await render(h(Calendar, { snap: next }));
    await tick();
    expect(details).toHaveBeenCalledTimes(2);
    expect(document.querySelector('.agenda-view')).toBeNull();
    expect(document.querySelector('.detail')?.textContent).toContain('previous description');
    expect(document.querySelector('.meeting-files')).toBeNull();
});
it('marks files on all-day pills and in the accessible name of each timeline button', async () => {
    const { snap } = await demo();
    for (const event of snap.events) event.hasAttachments = true;
    await render(h(Calendar, { snap }));
    for (const selector of ['.allday .pill', '.timeline-meeting-main']) {
        const target = document.querySelector(selector)!;
        expect(target.querySelector('.file-marker')).toBeTruthy();
        expect(target.getAttribute('aria-label')).toContain('Attachments');
    }
});

it('does not expose a meeting description or attachment list in the browser demo in privacy mode', async () => {
    const { api, snap } = await demo();
    const event = snap.events.find((e) => e.hasAttachments)!;
    await api.setPrivacyMode(true);
    expect(await api.getDetails(event.id)).toEqual({ attendees: [] });
    await expect(api.meetingFiles(event.id, 'preview', 'demo-outline')).rejects.toThrow();
});
