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
