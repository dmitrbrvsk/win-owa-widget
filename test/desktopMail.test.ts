import { expect, it, vi } from 'vitest';

import { type MailPage } from '../src/shared/mail';

import { bootWidget } from './widgetRuntime';

async function openMailWindow() {
    const h = await bootWidget();
    await h.call('popup', 'openSettings');
    const { settings } = await h.snap('settings');
    await h.call('settings', 'saveSettings', { settings: { ...settings, mailEnabled: true } });
    await h.call('popup', 'openMail');
    const { runtime } = await import('../src/main/app-runtime');
    return { h, settings, runtime, win: h.win('mail') };
}

it('opens the optional inbox through the desktop bridge and closes it in privacy mode', async () => {
    // Arrange
    const { h, settings, win } = await openMailWindow();

    // Act
    const { account } = (await h.snap('mail')).participantGroups;
    const page = (await h.call('mail', 'mailInbox', account, 0)) as MailPage;
    const item = await h.call('mail', 'mailMessage', account, page.messages[0].id);
    await h.call('mail', 'mailSeen', account, [page.messages[0].id]);
    const seen = await h.call('mail', 'mailMessage', account, page.messages[0].id);
    const folders = await h.call('mail', 'mailFolders', account);
    const results = (await h.call('mail', 'mailList', account, 'inbox', 'Мария')) as MailPage;
    const thread = await h.call('mail', 'mailThread', account, results.messages[0].id);
    const preview = await h.call('mail', 'mailFiles', account, 'demo-mail-2', 'preview', 'notes');
    await h.call('popup', 'setPrivacyMode', true);

    // Assert
    expect(folders).toContainEqual(expect.objectContaining({ id: 'sentitems' }));
    expect(results.messages).toHaveLength(1);
    expect(thread).toMatchObject({ messages: [{ id: 'demo-mail-2' }] });
    expect(preview).toHaveProperty('text', expect.stringContaining('Повестка'));
    expect(settings.mailEnabled).toBe(false);
    expect(item).toMatchObject({ subject: page.messages[0].subject, isRead: false });
    expect(seen).toMatchObject({ isRead: true });
    expect(win.destroyed).toBe(true);
    await expect(h.call('popup', 'openMail')).rejects.toThrow('Mail is disabled');
});

it('closes the mail window of a changed account without the draft question', async () => {
    const { runtime, win } = await openMailWindow();
    const destroy = vi.spyOn(win, 'destroy');
    runtime.service.emit('accountChanged');
    expect(destroy).toHaveBeenCalledOnce();
});

it('asks before closing a mail window that holds an unsent draft', async () => {
    const { win } = await openMailWindow();
    const { dialog } = await import('electron');
    vi.spyOn(dialog, 'showMessageBoxSync').mockReturnValueOnce(1);
    const event = { preventDefault: vi.fn() };
    win.webContents.emit('will-prevent-unload', event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
});

it('opens the free time search with the people of a letter until privacy mode', async () => {
    const { h } = await openMailWindow();
    const { account } = (await h.snap('mail')).participantGroups;
    const page = (await h.call('mail', 'mailInbox', account, 0)) as MailPage;
    await h.call('mail', 'mailMessage', account, page.messages[0].id);

    await h.call('mail', 'mailFindTime', account, page.messages[0].id);
    const opened = await h.call('availability', 'getFindTime');
    await h.call('popup', 'setPrivacyMode', true);
    await h.call('popup', 'setPrivacyMode', false);
    await h.call('popup', 'openAvailability');

    expect(opened).toHaveProperty('title', page.messages[0].subject);
    expect(await h.call('availability', 'getFindTime')).toBeNull();
});
