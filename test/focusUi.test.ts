// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { WeeklyFocus } from '../src/renderer/weekly-focus';
import { DEFAULT_PREFERENCES } from '../src/shared/meeting-extras';

import { demo, element, press } from './demoScreen';
import { click, meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it.each(['ru', 'en'])(
    'detects existing conflicts even after reaching the weekly goal in %s',
    async (lang) => {
        // Arrange
        const { snap } = await demo(`lang=${lang}`);
        const now = new Date();
        const onReplace = vi.fn();
        const focus = {
            ...meeting,
            isOrganizer: true,
            title: 'Focus Time',
            start: new Date(2027, 0, 12, 10).toISOString(),
            end: new Date(2027, 0, 12, 11).toISOString(),
        };
        snap.events = [focus, { ...focus, id: 'conflict', title: 'Review' }];
        snap.extraPreferences = { ...DEFAULT_PREFERENCES, focusCount: 1 };
        await render(h(WeeklyFocus, { snap, day: now, now, onClose: vi.fn(), onReplace }));

        // Act
        await press('.planning-controls button');
        await press('.planning-slot button');

        // Assert
        expect(document.body.textContent).toContain(
            lang === 'ru' ? 'Цель на неделю уже выполнена' : 'The weekly goal is already met',
        );
        expect(onReplace.mock.calls[0][0]).toBe(focus);
        expect(onReplace.mock.calls[0][1].start).toBeGreaterThan(now.getTime());
    },
);

it.each(['ru', 'en'])('reports missing gaps in a past week in %s', async (lang) => {
    // Arrange
    const { snap } = await demo(`lang=${lang}`);
    const onClose = vi.fn();
    await render(
        h(WeeklyFocus, {
            snap,
            day: new Date(2026, 0, 1),
            now: new Date(),
            onClose,
            onReplace: vi.fn(),
        }),
    );

    // Act
    await press('.planning-controls button');
    await act(async () => {
        element('dialog').dispatchEvent(new Event('cancel'));
    });

    // Assert
    expect(document.body.textContent).toContain(
        lang === 'ru' ? 'Свободных окон меньше цели' : 'Fewer gaps than requested',
    );
    expect(onClose).toHaveBeenCalledOnce();
});

it('does not propose the same focus blocks again after saving', async () => {
    // Arrange
    const { snap, api } = await demo('lang=ru');
    const now = new Date();
    const save = vi.spyOn(api, 'reserveFocusPlan');
    await render(h(WeeklyFocus, { snap, day: now, now, onClose: vi.fn(), onReplace: vi.fn() }));

    // Act
    await click('Подобрать окна');
    const proposed = element('.planning-slot').textContent;
    await press('.planning-slot input');
    await press('.planning-slot input');
    await click('Создать выбранные блоки');
    await click('Подобрать окна');
    const next = element('.planning-slot').textContent;
    await click('Закрыть');

    // Assert
    expect(save.mock.calls[0][0].slots).toHaveLength(4);
    expect(next).not.toBe(proposed);
});

it('writes the planned week like the other windows do', async () => {
    // Arrange
    const { snap } = await demo();
    const now = new Date(2027, 0, 11, 9);

    // Act
    await render(h(WeeklyFocus, { snap, day: now, now, onClose: vi.fn(), onReplace: vi.fn() }));

    // Assert
    expect(element('dialog p').textContent).toContain('11–17 Jan 2027');
});
