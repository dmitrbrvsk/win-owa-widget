// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Settings } from '../src/renderer/settings';

import { demo, element, press, tick } from './demoScreen';
import { click, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each(['restored', 'unavailable'] as const)(
    'displays the storage state %s and lets the user adjust the reminder rules',
    async (recovery) => {
        // Arrange
        const { api, snap } = await demo();
        snap.extrasStorage = { nearLimit: true, recovery };
        const save = vi.spyOn(api, 'saveExtraPreferences');
        await render(h(Settings, { snap }));

        // Act
        const warnings = document.querySelectorAll('.msg.bad').length;
        await press('[role=switch][aria-label="Smart reminders"]');
        await typeText(element<HTMLInputElement>('.extra-field input[type=number]'), '12');
        await press('[role=switch][aria-label="Always-on-top mini widget"]');
        await press('[aria-labelledby=meetings-title] details input[type=checkbox]');
        await typeText(
            element<HTMLInputElement>('input[placeholder="company.ru, example.org"]'),
            'example.org',
        );
        await click(t.save);
        await tick();

        // Assert
        expect(warnings).toBe(2);
        expect(save.mock.calls[0][1]).toMatchObject({
            normal: 12,
            mini: true,
            checks: { domains: 'example.org' },
        });
    },
);

it.each([true, false])(
    'handles unavailable and empty notification history (%s)',
    async (failed) => {
        // Arrange
        const { api, snap } = await demo();
        const history = vi.spyOn(api, 'getExtraHistory');
        if (failed) history.mockRejectedValue(new Error('missing'));
        else history.mockResolvedValue([]);
        await render(h(Settings, { snap }));

        // Act
        await click('Notification history');

        // Assert
        expect(document.body.textContent).toContain(failed ? 'missing' : 'No history');
    },
);

it('isolates favorite rooms across account changes in the browser demo', async () => {
    const { api, snap } = await demo();
    const room = 'https://example.org/alex';
    const email = 'alex@example.org';
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await api.saveExtraPreferences(snap.participantGroups.account, {
        colleagues: [{ email, room }],
    });
    await api.saveSettings({
        settings: {
            ...snap.settings,
            account: { ...snap.settings.account, serverUrl: 'https://other.example.org' },
        },
    });
    const second = await api.getSnapshot();
    expect(second.participantGroups.account).not.toBe(snap.participantGroups.account);
    await expect(
        api.openColleagueRoom(second.participantGroups.account, email, room),
    ).rejects.toThrow();
    expect(open).not.toHaveBeenCalled();
    expect(second.extraPreferences?.colleagues).toBeUndefined();
    await api.saveSettings({ settings: snap.settings });
    expect((await api.getSnapshot()).extraPreferences?.colleagues).toEqual([{ email, room }]);
});
