import { expect, it } from 'vitest';

import { type MailPage } from '../src/shared/mail';

import { bootWidget } from './widgetRuntime';

it('opens the optional inbox through the desktop bridge and closes it in privacy mode', async () => {
    // Arrange
    const h = await bootWidget();
    await h.call('popup', 'openSettings');
    const { settings } = await h.snap('settings');
    await h.call('settings', 'saveSettings', { settings: { ...settings, mailEnabled: true } });

    // Act
    await h.call('popup', 'openMail');
    const win = h.win('mail');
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
