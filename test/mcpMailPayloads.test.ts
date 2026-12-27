import { describe, expect, it } from 'vitest';

import {
    conversationPage,
    foldersIn,
    moveResults,
    searchResults,
    threadOf,
} from '../src/main/owa/mail-parsers';
import { EXCHANGE_TYPE } from '../src/main/owa/mail-parsers-core';
import {
    findConversationPayload,
    folderTarget,
    getFolderPayload,
    moveItemsPayload,
    updateItemsPayload,
} from '../src/main/owa/mail-payloads';
import { executeSearchPayload, startSearchPayload } from '../src/main/owa/mail-search-payloads';
import { createMessageSoap, plainTextToHtml } from '../src/main/owa/mail-send-soap';
import { htmlToText } from '../src/shared/html-text';

function typeOf(value: unknown): unknown {
    return value && typeof value === 'object'
        ? (value as Record<string, unknown>)[EXCHANGE_TYPE]
        : undefined;
}

describe('mail payloads and SOAP', () => {
    it('maps folder aliases and builds folder and conversation requests', () => {
        expect(folderTarget(undefined)).toBe('inbox');
        expect(folderTarget('Sent')).toBe('sentitems');
        expect(folderTarget('custom-1')).toBe('custom-1');
        const folder = getFolderPayload('inbox', 'UTC') as Record<string, unknown>;
        expect((folder.Body as Record<string, unknown>).FolderIds).toBeDefined();
        const page = findConversationPayload('inbox', 'key', 'unread', 10, 'UTC') as Record<
            string,
            unknown
        >;
        const body = page.Body as Record<string, unknown>;
        expect(body.ViewFilter).toBe('Unread');
        expect(typeOf(body.Paging)).toBe('SeekToConditionPageView:#Exchange');
    });

    it('builds mark, move and search requests', () => {
        const update = updateItemsPayload([{ id: 'a' }], { field: 'IsRead', isRead: true }, 'UTC');
        expect(typeOf(update)).toBe('UpdateItemJsonRequest:#Exchange');
        const move = moveItemsPayload([{ id: 'a' }], 'archive', 'UTC');
        expect(typeOf(move)).toBe('MoveItemJsonRequest:#Exchange');
        const start = startSearchPayload('s1', 'inbox', 'UTC');
        expect(typeOf(start)).toBe('StartSearchSessionJsonRequest:#Exchange');
        const search = executeSearchPayload(
            's1',
            {
                text: 'plan',
                folder: 'inbox',
                from: ['a@example.test'],
                hasAttachments: true,
                receivedFrom: '2026-10-01',
                receivedTo: '2026-10-02',
            },
            0,
            25,
            'UTC',
        );
        const query = (search.Body as Record<string, unknown>).Query as string;
        expect(query).toContain('plan');
        expect(query).toContain('from:"a@example.test"');
        expect(query).toContain('hasattachment:true');
    });

    it('escapes outgoing text and builds reply SOAP', () => {
        expect(plainTextToHtml('<b>x</b>')).toContain('&lt;b&gt;x&lt;/b&gt;');
        expect(plainTextToHtml('a\nb')).toContain('a<br>b');
        const reply = createMessageSoap({
            kind: 'reply',
            reference: { id: 'id-1', changeKey: 'ck-1' },
            to: [],
            cc: ['cc@example.test'],
            subject: 'Re: x',
            body: 'text',
        });
        expect(reply).toContain('<t:ReplyToItem>');
        expect(reply).toContain('ReferenceItemId');
        expect(reply).toContain('SendAndSaveCopy');
        const fresh = createMessageSoap({
            kind: 'new',
            to: ['to@example.test'],
            cc: [],
            subject: 'Hi',
            body: 'text',
        });
        expect(fresh).toContain('<t:Message>');
    });
});

describe('mail parsers and html text', () => {
    it('reads folders from a nested directory tree and ignores non-mail folders', () => {
        const folders = foldersIn({
            Root: {
                FolderId: { Id: 'inbox-id' },
                DistinguishedFolderId: 'inbox',
                DisplayName: 'Inbox',
                UnreadCount: 2,
                TotalCount: 5,
                __type: 'Folder:#Exchange',
                FolderClass: 'IPF.Note',
            },
            Other: [
                { FolderId: { Id: 'cal-id' }, __type: 'CalendarFolder:#Exchange' },
                {
                    FolderId: { Id: 'rss-id' },
                    __type: 'Folder:#Exchange',
                    FolderClass: 'IPF.Note.OutlookHomepage',
                },
            ],
        });
        expect(folders).toEqual([
            {
                id: 'inbox-id',
                distinguishedId: 'inbox',
                name: 'Inbox',
                parentId: undefined,
                unreadCount: 2,
                totalCount: 5,
            },
        ]);
    });

    it('reads a conversation page and its cursors', () => {
        const page = conversationPage(
            {
                Body: {
                    Conversations: [
                        {
                            ConversationId: { Id: 'conv-1' },
                            ConversationTopic: 'Plan',
                            UniqueSenders: ['Alice'],
                            Preview: 'Hi',
                            MessageCount: 2,
                            UnreadCount: 1,
                            InstanceKey: 'key-1',
                            ItemIds: [{ ItemId: { Id: 'msg-1', ChangeKey: 'ck-1' } }],
                        },
                    ],
                    TotalConversationsInView: 2,
                    IndexedOffset: 1,
                },
            },
            1,
        );
        expect(page.totalInView).toBe(2);
        expect(page.hasMore).toBe(true);
        expect(page.nextCursor).toBe('key-1');
        expect(page.conversations[0].senderEmail).toBeUndefined();
    });

    it('reads thread messages newest first and escapes text bodies', () => {
        const thread = threadOf(
            {
                Body: {
                    ResponseMessages: {
                        Items: [
                            {
                                Conversation: {
                                    TotalConversationNodesCount: 2,
                                    ConversationNodes: [
                                        {
                                            Items: [
                                                {
                                                    ItemId: { Id: 'old', ChangeKey: 'c1' },
                                                    Subject: 'Older',
                                                    DateTimeReceived: '2026-10-15T09:00:00.000Z',
                                                    UniqueBody: { BodyType: 'Text', Value: 'one' },
                                                },
                                                {
                                                    ItemId: { Id: 'new', ChangeKey: 'c2' },
                                                    Subject: 'Newer',
                                                    DateTimeReceived: '2026-10-16T09:00:00.000Z',
                                                    UniqueBody: {
                                                        BodyType: 'Text',
                                                        Value: 'two <b>x</b>',
                                                    },
                                                },
                                            ],
                                        },
                                    ],
                                },
                            },
                        ],
                    },
                },
            },
            'conv-1',
        );
        expect(thread.messages.map((m) => m.ref.id)).toEqual(['new', 'old']);
        expect(thread.messages[0].bodyHtml).toContain('&lt;b&gt;');
        expect(thread.totalMessageCount).toBe(2);
    });

    it('reads search refiners and move failures', () => {
        const page = searchResults(
            {
                Body: {
                    SearchResults: {
                        Conversations: [],
                        MoreResultsAvailable: true,
                        SearchTerms: ['plan'],
                        SearchRefiners: [
                            {
                                __type: 'PeopleRefinerType:#Exchange',
                                SmtpAddress: 'a@example.test',
                                DisplayName: 'Alice',
                                ResultCount: 3,
                            },
                            {
                                __type: 'FolderRefinerType:#Exchange',
                                FolderId: { Id: 'f-1' },
                                ResultCount: 2,
                            },
                        ],
                    },
                },
            },
            0,
        );
        expect(page.moreAvailable).toBe(true);
        expect(page.refiners).toEqual([
            { kind: 'sender', name: 'Alice', email: 'a@example.test', count: 3 },
            { kind: 'folder', folderId: 'f-1', count: 2 },
        ]);
        expect(
            moveResults(
                {
                    Body: {
                        ResponseMessages: {
                            Items: [
                                { ResponseClass: 'Success', Items: [{ ItemId: { Id: 'moved' } }] },
                                { ResponseClass: 'Error', ResponseCode: 'ErrorItemNotFound' },
                            ],
                        },
                    },
                },
                3,
            ),
        ).toEqual([
            { ok: true, ref: { id: 'moved' } },
            { ok: false, reason: 'ErrorItemNotFound' },
            { ok: false, reason: 'NoAnswer' },
        ]);
    });

    it('turns HTML into plain text without scripts or styles', () => {
        expect(
            htmlToText(
                '<style>p{color:red}</style><script>alert(1)</script><p>Привет &amp; <b>мир</b></p><div>строка2<br>строка3</div>',
            ),
        ).toBe('Привет & мир\n\nстрока2\nстрока3');
        expect(htmlToText('<p>a &#x41; &#66;</p>')).toBe('a A B');
    });
});
