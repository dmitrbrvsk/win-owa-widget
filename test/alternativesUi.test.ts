// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { AlternativeTimes } from '../src/renderer/alternative-times';

import { demo, press } from './demoScreen';
import { click, meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it.each(['en', 'ru'] as const)('shows both partial and empty results in %s', async (lang) => {
    // Arrange
    const { api } = await demo();
    vi.spyOn(api, 'alternativeTimes').mockResolvedValue({ choices: [], partial: true });
    await render(h(AlternativeTimes, { lang, event: meeting, events: [meeting], toast: vi.fn() }));

    // Act
    await press('button');

    // Assert
    expect(document.body.textContent).toContain(
        lang === 'ru' ? 'Нет общих окон' : 'No shared times',
    );
    expect(document.body.textContent).toContain(
        lang === 'ru' ? 'Не все адреса доступны' : 'Some addresses unavailable',
    );
});

it.each(['en', 'ru'] as const)('passes an organizer choice to the editor in %s', async (lang) => {
    // Arrange
    const { api } = await demo();
    const event = { ...meeting, isOrganizer: true };
    const choice = { start: meeting.start, end: meeting.end };
    vi.spyOn(api, 'alternativeTimes').mockResolvedValue({ choices: [choice], partial: false });
    const edit = vi.spyOn(api, 'openEditMeeting');
    await render(h(AlternativeTimes, { lang, event, events: [event], toast: vi.fn() }));

    // Act
    await press('button');
    await press('button', 1);

    // Assert
    expect(edit).toHaveBeenCalledExactlyOnceWith(event.id, choice);
});

it('sends Russian alternatives as tentative and tolerates a failed lookup', async () => {
    // Arrange
    const { api } = await demo();
    const event = { ...meeting, changeKey: 'key' };
    const choice = { start: meeting.start, end: meeting.end };
    vi.spyOn(api, 'alternativeTimes')
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ choices: [choice], partial: false });
    const send = vi
        .spyOn(api, 'replyToMeeting')
        .mockResolvedValue({ status: 'replied', invited: 1 });
    const toast = vi.fn();
    await render(
        h(AlternativeTimes, {
            lang: 'ru',
            event,
            events: [event, { ...event, id: 'own', isOrganizer: true }],
            toast,
        }),
    );

    // Act
    await press('button');
    await press('button');
    await click('Под вопросом · предложить варианты…');

    // Assert
    expect(toast).toHaveBeenCalledWith('offline');
    expect(send.mock.calls[0][0].comment).toContain('Предлагаю другое время');
    expect(toast).toHaveBeenCalledWith('Предложение отправлено', 'done');
});
