// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { MeetingPreparation } from '../src/renderer/meeting-preparation';
import { EMPTY_MEETING } from '../src/shared/meeting-extras';

import { demo, element, press, tick } from './demoScreen';
import { meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
const event = { ...meeting, isRecurring: true };
const task = { id: 'item', text: 'Book room', done: false };
const url = 'https://example.org/doc';
const extras = { ...EMPTY_MEETING, tasks: [task], links: [{ title: '', url }] };
async function unfold() {
    await press('.preparation-card > summary');
    await tick();
}
it.each(['ru', 'en'] as const)(
    'shows pending tasks, notes and the preceding occurrence in %s',
    async (lang) => {
        // Arrange
        const { api } = await demo();
        vi.spyOn(api, 'getPreparation').mockResolvedValue({
            extras,
            note: 'Today',
            previous: {
                start: meeting.start,
                note: '',
                tasks: [{ ...task, text: 'Previous task' }],
            },
        });

        // Act
        const details = { bodyText: 'Agenda of the card itself', attendees: [] };
        await render(h(MeetingPreparation, { event, account: 'work', lang, details }));
        await unfold();

        // Assert
        for (const label of [
            'Today',
            'Previous task',
            task.text,
            lang === 'ru' ? 'Без заметок' : 'No notes',
            'example.org',
        ])
            expect(document.body.textContent).toContain(label);
        // The description below the card already shows it.
        expect(document.body.textContent).not.toContain('Agenda of the card itself');
    },
);

it.each(['ru', 'en'] as const)(
    'recovers preparation after refresh and exposes link errors in %s',
    async (lang) => {
        // Arrange
        const { api } = await demo();
        vi.spyOn(api, 'getPreparation')
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue({ extras, note: '' });
        vi.spyOn(api, 'openUrl').mockRejectedValue(new Error('blocked'));
        vi.spyOn(api, 'saveMeetingExtras').mockRejectedValue(new Error('conflict'));
        const details = { bodyText: 'Read https://example.org/agenda', attendees: [] };
        await render(h(MeetingPreparation, { event, account: 'work', lang, details }));
        await unfold();

        // Act
        const failed = element('[role=alert]').textContent;
        await press('.preparation-content button');
        await press('.preparation-links button');
        const blocked = element('[role=alert]').textContent;
        await press('.preparation-links button', 2);

        // Assert
        expect(failed).toBe('offline');
        expect(blocked).toBe('blocked');
        expect(element('[role=alert]').textContent).toBe('conflict');
        expect(document.body.textContent).toContain(
            lang === 'ru' ? 'Предыдущая встреча серии не найдена' : 'No previous occurrence',
        );
    },
);
