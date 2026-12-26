import { vi } from 'vitest';

import { type HttpResponse } from '../src/main/owa/http';
import { createMailClient } from '../src/main/owa/mail-client';
import { createMailTransport, type MailTransportHost } from '../src/main/owa/mail-transport';

export function response(data: unknown, status = 200): HttpResponse {
    const body = Buffer.isBuffer(data)
        ? data
        : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data));
    return {
        status,
        url: 'https://mail.example.test',
        headers: {},
        redirects: [],
        body,
        text: () => body.toString('utf8'),
    };
}
export function batch(...items: unknown[]) {
    return response({ Body: { ResponseMessages: { Items: items } } });
}
export function mailbox() {
    const file = Buffer.alloc(150_007, 0x6a);
    const received = new Date(Date.now() - 10_000).toISOString();
    const item = { Id: 'private-item', ChangeKey: 'private-version' };
    const sender = { Name: 'Alice Example', EmailAddress: 'alice@example.test' };
    const conversation = {
        ConversationId: { Id: 'private-thread' },
        ConversationTopic: 'Сверка отчёта',
        UniqueSenders: [sender.Name],
        SenderSMTPAddress: sender.EmailAddress,
        LastDeliveryTime: received,
        ItemIds: [item],
        MessageCount: 1,
        UnreadCount: 1,
        HasAttachments: true,
        InstanceKey: 'private-page',
    };
    const message = {
        ItemId: item,
        Subject: conversation.ConversationTopic,
        DateTimeReceived: received,
        From: { Mailbox: sender },
        ToRecipients: [{ Mailbox: { EmailAddress: 'me@example.test' } }],
        CcRecipients: [{ EmailAddress: 'bob@example.test' }],
        BccRecipients: [{ EmailAddress: 'hidden@example.test' }],
        Body: { BodyType: 'HTML', Value: '<p>Итог &amp; план</p><script>hidden-script</script>' },
        Attachments: [
            {
                AttachmentId: { Id: 'private-attachment' },
                Name: 'отчёт.csv',
                Size: file.length,
                ContentType: 'text/csv',
            },
        ],
    };
    const folders = [
        {
            FolderId: { Id: 'private-root' },
            DisplayName: 'Inbox',
            DistinguishedFolderId: 'inbox',
            UnreadCount: 1,
            TotalCount: 1,
        },
        {
            FolderId: { Id: 'private-folder' },
            ParentFolderId: { Id: 'private-root' },
            DisplayName: 'Reports',
        },
    ];
    const success = { ResponseClass: 'Success', ResponseCode: 'NoError' };
    const service = vi.fn<MailTransportHost['service']>(async (action, payload) => {
        const json = JSON.stringify(payload);
        switch (action) {
            case 'FindConversation':
                return response({
                    Body: {
                        Conversations: json.includes('sentitems') ? [] : [conversation],
                        IndexedOffset: 1,
                        TotalConversationsInView: 1,
                    },
                });
            case 'GetConversationItems':
                return batch({
                    ...success,
                    Conversation: {
                        ConversationNodes: [{ Items: [message] }],
                        TotalConversationNodesCount: 1,
                    },
                });
            case 'GetItem':
                return batch({ ...success, Items: [message] });
            case 'StartSearchSession':
            case 'EndSearchSession':
                return batch(success);
            case 'ExecuteSearch':
                return response({
                    Body: {
                        SearchResults: {
                            Conversations: [conversation],
                            MoreResultsAvailable: false,
                            SearchTerms: ['план'],
                            SearchRefiners: [
                                {
                                    __type: 'PeopleRefinerType:#Exchange',
                                    SmtpAddress: sender.EmailAddress,
                                    ResultCount: 1,
                                },
                                {
                                    __type: 'AttachmentRefinerType:#Exchange',
                                    HasAttachment: true,
                                    ResultCount: 1,
                                },
                                {
                                    __type: 'FolderRefinerType:#Exchange',
                                    FolderId: 'private-folder',
                                    ResultCount: 1,
                                },
                            ],
                        },
                    },
                });
            case 'UpdateItem':
                message.ItemId = { ...item, ChangeKey: 'private-new' };
                return batch({
                    ...success,
                    Items: [{ ItemId: message.ItemId }],
                });
            case 'MoveItem':
                return batch({ ...success, Items: [{ ItemId: { Id: 'private-moved' } }] });
            case 'GetFolder':
                return batch({ ...success, Folders: [folders[0]] });
            default:
                throw new Error(`Unexpected fake OWA call: ${action}`);
        }
    });
    const send = vi.fn<MailTransportHost['send']>(async (req) => {
        if (req.url.includes('sessiondata.ashx')) return response({ Folders: folders });
        if (req.url.includes('GetFileAttachment')) return response(file);
        throw new Error('Unexpected fake HTTP request');
    });
    const ewsSend = vi.fn<MailTransportHost['ewsSend']>(async () =>
        response(
            '<m:CreateItemResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode></m:CreateItemResponseMessage>',
        ),
    );
    const base = 'https://mail.example.test';
    const transport = createMailTransport({
        service,
        send,
        ewsSend,
        base,
        url: (path) => base + path,
        ensureCanary: async () => 'private-canary',
        withSession: (call) => call(),
        timeZone: async () => 'UTC',
    });
    const client = createMailClient(transport);
    return { client, file, message, conversation, folders, service, send, ewsSend, success, item };
}
