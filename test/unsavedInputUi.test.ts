// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { AccountManagement } from '../src/renderer/account-management';
import { Create } from '../src/renderer/create';
import { Settings } from '../src/renderer/settings';

import { choose, demo, element, tick } from './demoScreen';
import { click, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

/** Whether the page holds its window open: the main process then asks the person before closing. */
function held() {
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    return unload.defaultPrevented;
}

it('holds a meeting form open from the first edit until the meeting is saved', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Create, { snap }));
    await tick();
    const fresh = held();

    // Act
    await typeText(element<HTMLInputElement>('#cm-title'), 'Planning');
    const typed = held();
    await click(t.saveMeeting);
    await tick();

    // Assert
    expect(document.body.textContent).toContain(t.createdTitle);
    expect([fresh, typed, held()]).toEqual([false, true, false]);
});

it('holds the settings open while a changed option is not saved', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Settings, { snap }));
    await tick();
    const fresh = held();
    const theme = 'select:has(option[value=dark])';

    // Act
    await choose(theme, 'dark');
    const changed = held();
    await choose(theme, snap.settings.theme);
    const restored = held();
    await choose(theme, 'dark');
    await click(t.save);

    // Assert
    expect([fresh, changed, restored, held()]).toEqual([false, true, false, false]);
});

it('holds the settings open for a typed password', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Settings, { snap }));

    // Act
    await typeText(element<HTMLInputElement>('input[type=password]'), 'demo');

    // Assert
    expect(held()).toBe(true);
});

it('holds the settings open until reminder preferences are saved', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Settings, { snap }));

    // Act
    await choose('#notification-profile', 'quiet');
    const changed = held();
    await click(t.save);
    await tick();

    // Assert
    expect([changed, held()]).toEqual([true, false]);
});

it.each([
    ['an account is renamed', undefined, '.account-appearance input'],
    ['a new account is filled in', 'Add account', '[name=server]'],
])('holds the settings open while %s', async (_case, opener, field) => {
    // Arrange
    const { snap } = await demo();
    snap.accounts = [{ id: 'one', label: 'Work', visible: true, color: '#123456', phase: 'ok' }];
    snap.selectedAccountId = 'one';
    snap.primaryAccountId = 'one';
    await render(h(AccountManagement, { snap }));
    const fresh = held();
    if (opener) await click(opener);

    // Act
    await typeText(element<HTMLInputElement>(field), 'test.example.org');

    // Assert
    expect([fresh, held()]).toEqual([false, true]);
});
