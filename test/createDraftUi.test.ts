// @vitest-environment jsdom
import { act, createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { Create } from '../src/renderer/create';
import { type CreateMeetingPrefill, type OwaApi } from '../src/shared/types';

import { key, render, snapshot, t, typeText } from './uiWidget';

const api = vi.hoisted(() => ({
    getCreatePrefill: vi.fn<OwaApi['getCreatePrefill']>(),
    onCreatePrefill: vi.fn<OwaApi['onCreatePrefill']>(),
    getMeetingTemplates: vi.fn<OwaApi['getMeetingTemplates']>(),
    getFrequent: vi.fn<OwaApi['getFrequent']>(),
    conference: vi.fn<OwaApi['conference']>(),
    resolvePeople: vi.fn<OwaApi['resolvePeople']>(),
    closeWindow: vi.fn<OwaApi['closeWindow']>(),
}));
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
        'confirm',
        vi.fn(() => true),
    );
    vi.setSystemTime(new Date('2027-01-11T09:00:00+03:00'));
    api.onCreatePrefill.mockReturnValue(vi.fn());
    api.getMeetingTemplates.mockResolvedValue([]);
    api.getFrequent.mockResolvedValue({ people: [], places: [] });
    api.conference.mockResolvedValue(null);
    api.resolvePeople.mockResolvedValue([]);
    api.closeWindow.mockResolvedValue(undefined);
});

async function openDraft() {
    const initial = Promise.withResolvers<CreateMeetingPrefill | null>();
    api.getCreatePrefill.mockReturnValue(initial.promise);
    const snap = snapshot();
    await render(createElement(Create, { snap }));
    const [replace] = api.onCreatePrefill.mock.calls[0];
    const title = document.querySelector<HTMLInputElement>('#cm-title')!;
    const required = document.querySelector<HTMLInputElement>('[role=combobox]')!;
    const switchAccount = () =>
        render(createElement(Create, { snap: { ...snap, selectedAccountId: 'other' } }));
    return { initial, replace, title, required, switchAccount };
}

it.each(['typing', 'push', 'account'])('ignores a late initial draft after %s', async (event) => {
    // Arrange
    const { initial, replace, title, switchAccount } = await openDraft();

    // Act
    if (event === 'typing') await typeText(title, 'New');
    else if (event === 'push') await act(async () => replace({ title: 'New' }));
    else await switchAccount();
    await act(async () => initial.resolve({ title: 'Stale' }));

    // Assert
    expect(title.value).toBe(event === 'account' ? '' : 'New');
});

it('clears local address errors when a new draft arrives with no recipients', async () => {
    // Arrange
    const { required, replace } = await openDraft();
    await typeText(required, 'bob@');
    await key(required, 'Enter');
    const error = t.peopleBadAddress('bob@');
    const before = document.body.textContent;

    // Act
    await act(async () => replace({ title: 'New' }));

    // Assert
    expect(before).toContain(error);
    expect(document.body.textContent).not.toContain(error);
});

it.each(['draft', 'account'])('forgets directory names on a new %s', async (change) => {
    // Arrange
    const bob = { name: 'Bob Lee', email: 'bob@example.org' };
    api.resolvePeople.mockResolvedValue([bob]);
    const { required, replace, switchAccount } = await openDraft();
    await act(async () => required.focus());
    await typeText(required, 'bo');
    await act(async () => {
        vi.advanceTimersByTime(250);
    });
    await key(required, 'ArrowDown');
    await key(required, 'Enter');
    const chip = () => document.querySelector('.chip')?.getAttribute('title');
    const before = chip();

    // Act
    if (change === 'draft') await act(async () => replace({ attendees: [bob.email] }));
    else await switchAccount();

    // Assert
    expect(before).toContain(bob.name);
    expect(chip()).toBe(bob.email);
});

it.each([true, false])(
    'only shows an initial IPC failure for the original draft (replaced=%s)',
    async (replaced) => {
        // Arrange
        const { initial, replace } = await openDraft();

        // Act
        if (replaced) await act(async () => replace({ title: 'New' }));
        await act(async () => initial.reject(new Error('Load failed')));

        // Assert
        expect(document.body.textContent.includes('Load failed')).toBe(!replaced);
    },
);

it('keeps unsaved meeting edits when declining a new time or duplicate', async () => {
    const { replace, title } = await openDraft();
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('confirm', confirm);
    await typeText(title, 'Negotiations');
    const body = document.querySelector<HTMLTextAreaElement>('#cm-body')!;
    await typeText(body, 'Check prices');

    await act(async () => replace({ start: '2027-01-11T12:00:00Z' }));
    expect(title.value).toBe('Negotiations');
    expect(body.value).toBe('Check prices');
    await act(async () => replace({ title: 'Duplicate' }));
    expect(title.value).toBe('Duplicate');
    expect(confirm).toHaveBeenCalledTimes(2);
});

it('does not create a meeting that would lose a name typed before an address', async () => {
    api.getCreatePrefill.mockResolvedValue({ title: 'Review' });
    await render(createElement(Create, { snap: snapshot() }));
    const required = document.querySelector<HTMLInputElement>('[role=combobox]')!;
    await typeText(required, 'petrov bob@example.com');
    await key(required, 'Enter', true);

    expect(document.body.textContent).toContain(t.peopleBadAddress('petrov'));
});
