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
    await h.call('popup', 'setPrivacyMode', true);

    // Assert
    expect(settings.mailEnabled).toBe(false);
    expect(item).toMatchObject({ subject: page.messages[0].subject });
    expect(win.destroyed).toBe(true);
    await expect(h.call('popup', 'openMail')).rejects.toThrow('Mail is disabled');
});
