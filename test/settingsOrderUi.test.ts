// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Settings } from '../src/renderer/settings';

import { demo, element, press, tick } from './demoScreen';
import { click, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

async function settings() {
    const data = await demo('lang=en');
    await render(h(Settings, { snap: data.snap }));
    await tick();
    return data;
}
const buttons = () => Array.from(document.querySelectorAll('button'), (b) => b.textContent);

it('saves the address, the options and the reminder rules with one button', async () => {
    // Arrange
    const { api } = await settings();
    const save = vi.spyOn(api, 'saveSettings');
    const extras = vi.spyOn(api, 'saveExtraPreferences');

    // Act
    await typeText(
        element<HTMLInputElement>('[aria-label="OWA server address"]'),
        'mail.example.org',
    );
    await press('[role=switch][aria-label="Always-on-top mini widget"]');
    await click(t.save);
    await tick();

    // Assert
    expect(buttons()).not.toContain('Apply');
    expect(buttons()).not.toContain('Save address');
    expect(save.mock.calls[0][0].settings.account.serverUrl).toBe('mail.example.org');
    expect(extras.mock.calls[0][1]).toEqual({ mini: true });
});

it('switches a reminder rule off and on without typing a magic number', async () => {
    // Arrange
    const { api } = await settings();
    const extras = vi.spyOn(api, 'saveExtraPreferences');
    await press('[role=switch][aria-label="Smart reminders"]');
    const toggle = '.extra-field input[type=checkbox]';
    const minutes = '.extra-field input[type=number]';

    // Act
    await press(toggle);
    const off = element<HTMLInputElement>(minutes).disabled;
    await press(toggle);
    const restored = element<HTMLInputElement>(minutes).value;
    await press(toggle);
    await click(t.save);
    await tick();

    // Assert
    expect([off, restored]).toEqual([true, '5']);
    expect(extras.mock.calls[0][1].normal).toBe(-1);
    expect(document.body.textContent).not.toContain('−1');
});

it('puts the invitation checks with new meetings, not with reminders', async () => {
    // Arrange, Act
    await settings();

    // Assert
    expect(element('.reminder-settings').textContent).not.toContain('Invitation checks');
    expect(element('[aria-labelledby=meetings-title]').textContent).toContain('Invitation checks');
});

it('jumps to a section from the list at the top', async () => {
    // Arrange
    await settings();
    const headings = Array.from(document.querySelectorAll('.settings h2'), (e) => e.textContent);
    const links = document.querySelectorAll('.settings-nav button');

    // Act
    await press('.settings-nav button', links.length - 1);

    // Assert
    expect(Array.from(links, (e) => e.textContent)).toEqual(headings);
    expect(document.activeElement?.textContent).toBe(headings.at(-1));
});

it('finds the mail options by search', async () => {
    // Arrange
    await settings();
    await press('[role=switch][aria-label="Enable mail"]');

    // Act
    await typeText(element<HTMLInputElement>('[aria-label="Search settings"]'), 'mail read');

    // Assert
    expect(element('.settings-matches').textContent).toContain('Mark as read when opened');
    expect(element('[aria-labelledby=mail-title]').textContent).toContain('Enable mail');
});
