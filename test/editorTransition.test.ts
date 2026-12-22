import { expect, it, vi } from 'vitest';

import { IPC } from '../src/shared/types';

import { online } from './onlineWidget';

async function switchingEditor() {
    const h = await online();
    const second = await h.call('settings', 'addAccount', {
        serverUrl: 'second.example.org',
        label: 'Second',
        username: '',
    });
    await h.call('settings', 'openCreateMeeting', { title: 'First' });
    await h.call('settings', 'openAvailability');
    await h.call('availability', 'selectAccount', second);
    const old = h.win('create');
    const finish = old.close.bind(old);
    const close = vi.spyOn(old, 'close').mockImplementation(() => {});
    const request = (title: string) => h.call('availability', 'openCreateMeeting', { title });
    return { h, second, old, finish, close, request };
}

it('waits for closed before handing the latest draft to the other account', async () => {
    // Arrange
    const { h, second, old, finish, close, request } = await switchingEditor();

    // Act
    await request('Second');
    await request('Latest');
    const during = await h.call('create', 'getCreatePrefill');
    finish();

    // Assert
    expect(close).toHaveBeenCalledTimes(1);
    expect(during).toEqual({ title: 'First' });
    expect(old.webContents.send).not.toHaveBeenCalledWith(IPC.createPrefill, expect.anything());
    expect(h.win('create')).not.toBe(old);
    expect((await h.snap('create')).selectedAccountId).toBe(second);
    expect(await h.call('create', 'getCreatePrefill')).toEqual({ title: 'Latest' });
});

it.each(['privacy', 'removal', 'quit'])('discards the pending editor on %s', async (reason) => {
    // Arrange
    const { h, second, finish, request } = await switchingEditor();
    await request('Second');

    // Act
    if (reason === 'privacy') {
        await h.call('settings', 'setPrivacyMode', true);
        await h.call('settings', 'setPrivacyMode', false);
    } else if (reason === 'removal') await h.call('settings', 'removeAccount', second);
    else h.app.emit('before-quit');
    finish();

    // Assert
    expect(() => h.win('create')).toThrow('Missing window create');
});

it('keeps the queued draft when a focus request arrives during closing', async () => {
    // Arrange
    const { h, finish, request, second } = await switchingEditor();
    await request('Queued');

    // Act
    await h.call('settings', 'openCreateMeeting');
    finish();

    // Assert
    expect((await h.snap('create')).selectedAccountId).toBe(second);
    expect(await h.call('create', 'getCreatePrefill')).toEqual({ title: 'Queued' });
});

it('reuses an editor for a new draft on the same account', async () => {
    // Arrange
    const h = await online();
    await h.call('settings', 'openCreateMeeting', { title: 'Original' });
    const editor = h.win('create');

    // Act
    await h.call('settings', 'openCreateMeeting', { title: 'New' });

    // Assert
    expect(h.win('create')).toBe(editor);
    expect((await h.snap('create')).selectedAccountId).toBe(h.account);
    expect(editor.webContents.send).toHaveBeenCalledWith(IPC.createPrefill, { title: 'New' });
});

it('does not clear the new editor when the destroyed window reports closed late', async () => {
    // Arrange
    const h = await online();
    await h.call('settings', 'openCreateMeeting');
    const old = h.win('create');
    old.destroyed = true;

    // Act
    await h.call('settings', 'openCreateMeeting', { title: 'Replacement' });
    old.emit('closed');

    // Assert
    expect(h.win('create')).not.toBe(old);
    expect(await h.call('create', 'getCreatePrefill')).toEqual({ title: 'Replacement' });
});
