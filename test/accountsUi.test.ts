// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { AccountFilters } from '../src/renderer/account-controls';
import { AccountManagement } from '../src/renderer/account-management';

import { choose, demo, element, press } from './demoScreen';
import { click, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
async function accounts(lang: string) {
    const { snap, api } = await demo(`lang=${lang}`);
    snap.accounts = [
        { id: 'one', label: 'Work', visible: true, color: '#123456', phase: 'ok' },
        { id: 'two', label: 'Team', visible: false, color: '#abcdef', phase: 'error' },
    ];
    snap.selectedAccountId = 'two';
    snap.primaryAccountId = 'one';
    return { snap, api };
}
it.each(['en', 'ru'])(
    'edits the selected account and switches to the primary in %s',
    async (lang) => {
        // Arrange
        const { snap, api } = await accounts(lang);
        const rename = vi.spyOn(api, 'renameAccount');
        const select = vi.spyOn(api, 'selectAccount');
        const primary = vi.spyOn(api, 'setPrimaryAccount');
        const remove = vi.spyOn(api, 'removeAccount');
        await render(h(AccountManagement, { snap }));

        // Act
        await typeText(element<HTMLInputElement>('form input'), 'Group');
        await typeText(element<HTMLInputElement>('input[type=color]'), '#ff0000');
        await press('form button');
        await press('div.account-actions button');
        await press('div.account-actions button', 1);
        await choose('select', 'one');
        await render(h(AccountManagement, { snap: { ...snap, selectedAccountId: 'one' } }));

        // Assert
        expect(rename).toHaveBeenCalledExactlyOnceWith('two', 'Group', '#ff0000');
        expect(primary).toHaveBeenCalledWith('two');
        expect(remove).toHaveBeenCalledWith('two');
        expect(select).toHaveBeenCalledWith('one');
        expect(document.body.textContent).toContain(
            lang === 'en' ? 'Primary account' : 'Основной аккаунт',
        );
    },
);

it.each(['en', 'ru'])(
    'allows cancelling account creation and shows a failed attempt in %s',
    async (lang) => {
        // Arrange
        const { snap, api } = await accounts(lang);
        const add = vi.spyOn(api, 'addAccount');
        const label = lang === 'en' ? 'Add account' : 'Добавить аккаунт';
        await render(h(AccountManagement, { snap }));

        // Act
        await click(label);
        await press('.account-fields button', 1);
        const cancelled = document.querySelector('.account-fields');
        await click(label);
        await typeText(element<HTMLInputElement>('[name=label]'), 'Test');
        await typeText(element<HTMLInputElement>('[name=server]'), 'test.example.org');
        await press('.account-fields .primary');

        // Assert
        expect(cancelled).toBeNull();
        expect(add.mock.calls[0][0]).toMatchObject({
            label: 'Test',
            serverUrl: 'test.example.org',
        });
        expect(element('[role=alert]').textContent).toContain('desktop app');
    },
);

it.each(['en', 'ru'])(
    'keeps individual visibility errors separate from showing all calendars in %s',
    async (lang) => {
        // Arrange
        const { snap, api } = await accounts(lang);
        snap.settings.privacyMode = true;
        const visible = vi.spyOn(api, 'setAccountVisible').mockRejectedValue(new Error('offline'));
        const all = vi.spyOn(api, 'showAllAccounts');
        await render(h(AccountFilters, { snap }));

        // Act
        await press('.account-filter input', 1);
        const error = document.body.textContent;
        await press('.account-filters button');

        // Assert
        expect(visible).toHaveBeenCalledWith('two', true);
        expect(error).toContain('offline');
        expect(all).toHaveBeenCalledOnce();
        expect(document.body.textContent).not.toContain('offline');
        expect(document.body.textContent).toContain(
            lang === 'en' ? 'Calendar Team' : 'Календарь Team',
        );
    },
);

it('displays selection failures without changing account data', async () => {
    // Arrange
    const { snap, api } = await accounts('en');
    vi.spyOn(api, 'selectAccount').mockRejectedValue(new Error('not available'));
    await render(h(AccountManagement, { snap }));

    // Act
    await choose('select', 'one');

    // Assert
    expect(element('.account-picker').textContent).toContain('not available');
    expect(element<HTMLInputElement>('form input').value).toBe('Team');
});
