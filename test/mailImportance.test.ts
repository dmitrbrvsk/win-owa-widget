import { expect, it } from 'vitest';

import { conversationList } from '../src/main/mail-browse';
import { type MailOperations } from '../src/main/mail-service';

const conversation = (id: string, importance: string) => ({
    id,
    topic: id,
    senders: [],
    preview: '',
    messageCount: 1,
    unreadCount: 0,
    hasAttachments: false,
    importance,
    isFlagged: false,
});

it('marks the letters of high importance in the list', async () => {
    const client = {
        conversations: async () => ({
            conversations: [conversation('urgent', 'High'), conversation('plain', 'Normal')],
        }),
    } as unknown as MailOperations;

    const page = await conversationList(client, 'inbox', '');

    expect(page.messages.map((m) => m.isImportant)).toEqual([true, false]);
});
