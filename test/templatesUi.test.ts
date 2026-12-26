// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { demoTemplate } from '../src/renderer/browser-demo-fixtures';
import { MeetingTemplates } from '../src/renderer/meeting-templates';

import { choose, demo, element, press } from './demoScreen';
import { render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
const getDraft = (name: string) => ({
    name,
    title: 'Standup',
    duration: 30,
    body: '',
    location: '',
    requiredAttendees: [],
    optionalAttendees: [],
});
it.each(['ru', 'en'])('saves, applies and removes a meeting template in %s', async (lang) => {
    // Arrange
    const { api, snap } = await demo(`lang=${lang}`);
    const onApply = vi.fn();
    await render(h(MeetingTemplates, { snap, getDraft, onApply }));

    // Act
    await typeText(element<HTMLInputElement>('input'), ' New template ');
    await press('button', 2);
    await press('button');
    await press('button', 1);
    const saved = await api.getMeetingTemplates(snap.participantGroups.account);

    // Assert
    expect(onApply.mock.calls[0][0]).toMatchObject({
        name: 'New template',
        duration: 30,
        title: 'Standup',
    });
    expect(saved.map((s) => s.id)).toEqual([demoTemplate.id]);
    expect(element<HTMLButtonElement>('button').disabled).toBe(true);
});

it.each(['getMeetingTemplates', 'saveMeetingTemplate', 'deleteMeetingTemplate'] as const)(
    'reports errors from %s',
    async (method) => {
        // Arrange
        const { api, snap } = await demo();
        vi.spyOn(api, method).mockRejectedValue(new Error('stale account'));

        // Act
        await render(h(MeetingTemplates, { snap, getDraft, onApply: vi.fn() }));
        if (method === 'saveMeetingTemplate') {
            await typeText(element<HTMLInputElement>('input'), 'Name');
            await press('button', 2);
        }
        if (method === 'deleteMeetingTemplate') {
            await choose('select', demoTemplate.id);
            await press('button', 1);
        }

        // Assert
        expect(element('[role=alert]').textContent).toContain('stale account');
    },
);
