// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { demoTemplate } from '../src/renderer/browser-demo-fixtures';
import { Create } from '../src/renderer/create';

import { choose, demo, element, press, tick } from './demoScreen';
import { button, click, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it('applies a template, edits the recipients and saves a reusable draft without recurrence', async () => {
    // Arrange
    const { api, snap } = await demo();
    const save = vi.spyOn(api, 'saveMeetingTemplate');
    await render(h(Create, { snap }));
    await tick();

    // Act
    await choose('.template-card select', demoTemplate.id);
    await click('Apply');
    await press('.people .chip button', 1);
    await typeText(element<HTMLInputElement>('input[placeholder="Room or call link"]'), 'Room 42');
    await typeText(element<HTMLTextAreaElement>('textarea'), 'Planning');
    await choose('[aria-label="Repeat"]', 'weekly');
    await typeText(element<HTMLInputElement>('.repeat-end input'), '5');
    await choose('.repeat-end select', 'until');
    await typeText(element<HTMLInputElement>('.repeat-end input'), '2027-04-15');
    await typeText(element<HTMLInputElement>('.template-card input'), 'Next sprint');
    await click('Save form');

    // Assert
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][1]).toMatchObject({
        name: 'Next sprint',
        body: 'Planning',
        duration: 45,
        location: 'Room 42',
        optionalAttendees: [],
    });
    expect(save.mock.calls[0][1]).not.toHaveProperty('recurrence');
});

it('prevents saving templates with invalid optional recipients', async () => {
    // Arrange
    const { api, snap } = await demo();
    const save = vi.spyOn(api, 'saveMeetingTemplate');
    await render(h(Create, { snap }));

    // Act
    await typeText(element<HTMLInputElement>('input[placeholder="Meeting title"]'), 'Test');
    await typeText(element<HTMLInputElement>('.people input', 1), 'bad@');
    await typeText(element<HTMLInputElement>('.template-card input'), 'Bad input');
    await click('Save form');

    // Assert
    expect(save).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('bad@');
});

it.each(['', 'Room 1'])(
    'inserts a conference link while preserving the original location "%s"',
    async (location) => {
        // Arrange
        const { api, snap } = await demo();
        const url = 'https://example.org/room';
        await api.conference({ kind: 'save', config: { mode: 'link', url } });
        await render(h(Create, { snap }));
        const place = element<HTMLInputElement>('input[placeholder="Room or call link"]');

        // Act
        await typeText(place, location);
        await click('Add link');
        const body = element<HTMLTextAreaElement>('textarea').value;

        // Assert
        expect(place.value).toBe(location || url);
        if (location) expect(body).toContain(url);
        expect(button('Add link').disabled).toBe(true);
    },
);

it('keeps new dates and times in sync and refuses a zero-length meeting', async () => {
    // Arrange
    const { api, snap } = await demo();
    const save = vi.spyOn(api, 'createMeeting');
    await render(h(Create, { snap }));

    // Act
    await typeText(element<HTMLInputElement>('input[placeholder="Meeting title"]'), 'Test');
    await typeText(element<HTMLInputElement>('input[type=date]'), '2027-01-15');
    await typeText(element<HTMLInputElement>('input[type=time]'), '14:00');
    await typeText(element<HTMLInputElement>('input[type=time]', 1), '14:00');
    await click('Save to calendar');

    // Assert
    expect(save).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(t.timeInvalid);
});
