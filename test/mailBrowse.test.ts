import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { expect, it, vi } from 'vitest';

import { MailService } from '../src/main/mail-service';
import { MailSession } from '../src/main/mail-session';
import { type OwaClient } from '../src/main/owa/client';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';

import { mailbox } from './mcpMailExchange';

function setup() {
    const exchange = mailbox();
    const settings = { ...DEFAULT_SETTINGS, mailEnabled: true };
    const service = new MailService({
        demo: false,
        settings,
        requestMail: async (call) => call({ mail: () => exchange.client } as unknown as OwaClient),
    });
    const session = new MailSession(
        (account) => ({
            key: String(account),
            label: 'Work',
            backend: service.desktop,
            check: () => {},
        }),
        async () => true,
    );
    return { exchange, session, settings };
}

it('limits folder and thread access to the selected mailbox and projects plain text without Bcc', async () => {
    // Arrange
    const { exchange, session } = setup();
    await expect(session.list('work', 'private-folder', '')).rejects.toThrow('Refresh folders');
    await expect(session.thread('work', 'private-thread')).rejects.toThrow('Refresh mail');

    // Act
    const folders = await session.folders('work');
    const page = await session.list('work', 'private-folder', '');
    const thread = await session.thread('work', page.messages[0].id);

    // Assert
    expect(folders).toEqual([
        { id: 'inbox', exchangeId: 'private-root', name: 'Inbox', unread: 1 },
        { id: 'private-folder', name: 'Reports', unread: 0 },
    ]);
    expect(thread.messages[0]).toMatchObject({
        body: 'Итог & план',
        attachments: [{ id: 'private-attachment' }],
    });
    expect(JSON.stringify(thread)).not.toContain('hidden');
    expect(exchange.service.mock.calls.map(([action]) => action)).toEqual([
        'FindConversation',
        'GetConversationItems',
    ]);
    await expect(session.thread('other', 'private-thread')).rejects.toThrow('Refresh mail');
    await expect(session.list('other', 'private-folder', '')).rejects.toThrow('Refresh folders');
});

it('binds search pages to the folder and query and closes abandoned search sessions', async () => {
    // Arrange
    const { exchange, session } = setup();
    const search = vi.spyOn(exchange.client, 'search');
    const end = vi.spyOn(exchange.client, 'endSearch');
    const thread = vi.spyOn(exchange.client, 'thread');
    search.mockResolvedValueOnce({
        sessionId: 'session',
        page: {
            conversations: [],
            rowCount: 25,
            moreAvailable: true,
            searchTerms: [],
            refiners: [],
            offset: 0,
        },
    });
    // Act
    const first = await session.list('work', 'msgfolderroot', ' plan ');
    await expect(session.list('work', 'inbox', 'plan', first.cursor)).rejects.toThrow(
        'Invalid page',
    );
    await expect(session.list('work', 'msgfolderroot', 'other', first.cursor)).rejects.toThrow(
        'Invalid page',
    );
    const page = await session.list('work', 'msgfolderroot', 'plan', first.cursor);
    await session.thread('work', page.messages[0].id);
    // Assert
    expect(end).toHaveBeenCalledExactlyOnceWith('session');
    expect(search).toHaveBeenLastCalledWith(
        { text: 'plan', folder: 'msgfolderroot', from: [] },
        25,
        25,
    );
    expect(thread).toHaveBeenCalledWith('private-thread', 20, true);
    await expect(session.list('work', 'msgfolderroot', ' ')).rejects.toThrow('Refresh folders');
    await expect(session.list('work', 'inbox', 'x'.repeat(201))).rejects.toThrow('Invalid search');
});

async function withFile() {
    const ctx = setup();
    await ctx.session.list('work', 'inbox', '');
    await ctx.session.thread('work', 'private-thread');
    return ctx;
}

it('previews and saves only files of loaded messages through the chosen path', async () => {
    // Arrange
    const { exchange, session } = await withFile();
    const dir = await mkdtemp(nodePath.join(tmpdir(), 'mail-test-'));
    const path = nodePath.join(dir, 'report.csv');
    const choose = vi.fn(async () => path);
    try {
        // Act
        await expect(
            session.files('work', 'private-item', 'save', 'forged', choose),
        ).rejects.toThrow('Attachment unavailable');
        const preview = await session.files(
            'work',
            'private-item',
            'preview',
            'private-attachment',
            choose,
        );
        const saved = await session.files(
            'work',
            'private-item',
            'save',
            'private-attachment',
            choose,
        );
        // Assert
        expect(choose).toHaveBeenCalledExactlyOnceWith(exchange.message.Attachments[0].Name);
        expect(preview.text).toBe(exchange.file.toString());
        expect(saved.saved).toBe(1);
        expect((await readFile(path)).equals(exchange.file)).toBe(true);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

it('blocks downloads if the account changes while the save dialog is open', async () => {
    // Arrange
    const { exchange, session } = await withFile();
    const choose = async () => {
        session.invalidate();
        return 'unused';
    };
    // Act
    const save = session.files('work', 'private-item', 'all', undefined, choose);
    // Assert
    await expect(save).rejects.toThrow('Mail account changed');
    expect(exchange.send).not.toHaveBeenCalled();
});

it('discards a preview when privacy mode is enabled during the request', async () => {
    // Arrange
    const { exchange, session, settings } = await withFile();
    vi.spyOn(exchange.client, 'attachment').mockImplementation(async () => {
        settings.privacyMode = true;
        return exchange.file;
    });
    // Act
    const preview = session.files('work', 'private-item', 'preview', 'private-attachment', vi.fn());
    // Assert
    await expect(preview).rejects.toThrow('Mail is disabled');
});

it('loads missing file details on demand and then allows preview', async () => {
    // Arrange
    const { exchange, session } = setup();
    const partial = await exchange.client.thread('private-thread', 20);
    const message = partial.messages[0];
    message.attachments = [];
    message.attachmentsIncomplete = true;
    vi.spyOn(exchange.client, 'thread').mockResolvedValueOnce(partial);
    const get = vi.spyOn(exchange.client, 'message');
    await session.list('work', 'inbox', '');
    // Act
    const thread = await session.thread('work', 'private-thread');
    expect(get).not.toHaveBeenCalled();
    const full = await session.message('work', message.ref.id);
    const file = await session.files(
        'work',
        message.ref.id,
        'preview',
        'private-attachment',
        vi.fn(),
    );
    // Assert
    expect(thread.messages[0].canExpand).toBe(true);
    expect(full.attachments).toHaveLength(1);
    expect(file.text).toBe(exchange.file.toString());
});
