// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

import { mailMock } from '../src/renderer/mail-mock';

import { snapshot } from './uiWidget';

it('checks the active demo mailbox and asks before simulating a reply', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    const mail = mailMock(() => snap);
    const confirmSend = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('confirm', confirmSend);

    // Act
    const page = await mail.mailInbox('work', 0);
    const message = await mail.mailMessage('work', page.messages[0].id);
    const reply = await mail.mailSend('work', {
        kind: 'reply',
        replyToId: message.id,
        body: 'Reply',
    });
    const send = await mail.mailSend('work', {
        kind: 'new',
        to: ['a@example.com'],
        subject: 'Demo',
        body: 'Test',
    });
    snap.settings.privacyMode = true;

    // Assert
    expect(reply.status).toBe('cancelled');
    expect(send.status).toBe('sent');
    expect(confirmSend).toHaveBeenCalledWith(expect.stringContaining(message.from.address));
    await expect(mail.mailInbox('work', 0)).rejects.toThrow('disabled');
    snap.settings.privacyMode = false;
    await expect(mail.mailMessage('other', message.id)).rejects.toThrow('account changed');
});

it('undoes a bulk move in the demo mailbox once', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    const mail = mailMock(() => snap);
    const inbox = async () => (await mail.mailInbox('work', 0)).messages.map((m) => m.id);

    // Act
    const moved = await mail.mailChange(
        'work',
        ['demo-mail-1', 'demo-mail-2'],
        'move',
        'deleteditems',
    );
    const emptied = await inbox();
    const { undo } = moved as { undo: string };
    const undone = await mail.mailUndo('work', undo);

    // Assert
    expect(emptied).toEqual([]);
    expect(undone).toEqual({ status: 'changed' });
    expect(await inbox()).toEqual(['demo-mail-1', 'demo-mail-2']);
    await expect(mail.mailUndo('work', undo)).rejects.toThrow('Nothing to undo');
});
