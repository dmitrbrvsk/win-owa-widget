// A stateful stand-in for Exchange behind the real client: only the network is replaced.
import { type HttpRequest, type HttpResponse } from '../src/main/owa/http';

import { envelope, response as freeBusy } from './availabilityResponseFixtures';
import { connect, reply, send } from './owaFixture';

export const ME = 'me@example.org';
const BOSS = { Name: 'Анна Петрова', EmailAddress: 'anna@example.org' };
const person = (address: string) => ({ Mailbox: { EmailAddress: address } });

interface Letter {
    id: string;
    subject: string;
    unread: boolean;
    attachment: boolean;
    flagged: boolean;
    importance: string;
    html: string;
}
const letter = (id: string, subject: string, extra: Partial<Letter> = {}): Letter => ({
    id,
    subject,
    unread: false,
    attachment: false,
    flagged: false,
    importance: 'Normal',
    html: `<p>${subject}</p>`,
    ...extra,
});

const VIEWS: Record<string, (item: Letter) => boolean> = {
    All: () => true,
    Unread: (item) => item.unread,
    HasAttachment: (item) => item.attachment,
    Flagged: (item) => item.flagged,
};

const success = { ResponseClass: 'Success', ResponseCode: 'NoError' };
const json = (data: unknown) => reply(JSON.stringify(data));
const items = (...list: unknown[]) => json({ Body: { ResponseMessages: { Items: list } } });
const received = () => new Date(Date.now() - 60_000).toISOString();

function conversation(item: Letter) {
    return {
        ConversationId: { Id: item.id },
        ConversationTopic: item.subject,
        UniqueSenders: [BOSS.Name],
        SenderSMTPAddress: BOSS.EmailAddress,
        LastDeliveryTime: received(),
        ItemIds: [{ Id: `${item.id}-item`, ChangeKey: 'v1' }],
        MessageCount: 1,
        UnreadCount: item.unread ? 1 : 0,
        HasAttachments: item.attachment,
        FlagStatus: item.flagged ? 'Flagged' : 'NotFlagged',
        Importance: item.importance,
        InstanceKey: `${item.id}-key`,
    };
}

function message(item: Letter) {
    return {
        ItemId: { Id: `${item.id}-item`, ChangeKey: 'v1' },
        ConversationId: { Id: item.id },
        Subject: item.subject,
        DateTimeReceived: received(),
        From: { Mailbox: BOSS },
        ToRecipients: [person(ME), person('ivan@example.org')],
        CcRecipients: [person('olga@example.org')],
        Importance: item.importance,
        IsRead: !item.unread,
        Body: { BodyType: 'HTML', Value: item.html },
    };
}

const ews = (body: string) => reply(`<s:Envelope><s:Body>${body}</s:Body></s:Envelope>`);
const answered = (name: string, extra = '') =>
    ews(
        `<m:${name}Response><m:ResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode></m:ResponseMessage>${extra}</m:${name}Response>`,
    );

export function fakeExchange() {
    const letters = [
        letter('budget', 'Бюджет', {
            unread: true,
            importance: 'High',
            html: '<p>Смета: <a href="https://docs.example.org/a_(1)">тут</a></p>',
        }),
        letter('report', 'Отчёт', { attachment: true }),
        letter('call', 'Позвонить', { flagged: true }),
    ];
    const oof = { state: 'Enabled', text: 'Я в отпуске' };
    /** The SOAP the client wrote, newest last. */
    const written: string[] = [];
    const byId = (id: string) => letters.find((item) => item.id === id)!;

    const operations: Record<string, (body: Record<string, never>) => HttpResponse> = {
        GetOwaUserConfiguration: () => json({ SessionSettings: { UserEmailAddress: ME } }),
        FindConversation: (body) => {
            const rows = letters.filter(VIEWS[body.ViewFilter]).map(conversation);
            return json({
                Body: {
                    Conversations: rows,
                    IndexedOffset: rows.length,
                    TotalConversationsInView: rows.length,
                },
            });
        },
        GetConversationItems: (body) => {
            const [{ ConversationId }] = body.Conversations as Array<{
                ConversationId: { Id: string };
            }>;
            return items({
                ...success,
                Conversation: {
                    ConversationNodes: [{ Items: [message(byId(ConversationId.Id))] }],
                    TotalConversationNodesCount: 1,
                },
            });
        },
        UpdateItem: () => {
            byId('budget').unread = false;
            return items({
                ...success,
                Items: [{ ItemId: { Id: 'budget-item', ChangeKey: 'v2' } }],
            });
        },
    };

    const soap: Array<[string, (body: string) => HttpResponse]> = [
        [
            '<m:ResolveNames',
            () =>
                answered(
                    'ResolveNames',
                    '<m:ResolutionSet><t:Resolution><t:Mailbox><t:Name>Пётр Сидоров</t:Name><t:EmailAddress>petr@example.org</t:EmailAddress><t:RoutingType>SMTP</t:RoutingType></t:Mailbox></t:Resolution></m:ResolutionSet>',
                ),
        ],
        // The asked day in half hours, busy from 10:00 to 12:00 of it.
        [
            'GetUserAvailabilityRequest',
            () => reply(envelope(freeBusy(`${'0'.repeat(20)}2222${'0'.repeat(24)}`))),
        ],
        [
            '<m:CreateItem',
            () =>
                ews(
                    '<m:CreateItemResponse><m:ResponseMessages><m:CreateItemResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode></m:CreateItemResponseMessage></m:ResponseMessages></m:CreateItemResponse>',
                ),
        ],
        [
            'GetUserOofSettingsRequest',
            () =>
                answered(
                    'GetUserOofSettings',
                    `<t:OofSettings><t:OofState>${oof.state}</t:OofState><t:ExternalAudience>Known</t:ExternalAudience><t:InternalReply><t:Message>${oof.text}</t:Message></t:InternalReply><t:ExternalReply><t:Message/></t:ExternalReply></t:OofSettings>`,
                ),
        ],
        [
            'SetUserOofSettingsRequest',
            (body) => {
                const [, state] = /<t:OofState>(\w+)</.exec(body)!;
                const [, text] = /<t:InternalReply><t:Message>([^<]*)</.exec(body)!;
                Object.assign(oof, { state, text });
                return answered('SetUserOofSettings');
            },
        ],
    ];

    function answer(req: HttpRequest): HttpResponse {
        const url = new URL(req.url);
        if (url.pathname.endsWith('/sessiondata.ashx'))
            return json({
                Folders: [
                    {
                        FolderId: { Id: 'root' },
                        DisplayName: 'Входящие',
                        DistinguishedFolderId: 'inbox',
                        UnreadCount: 1,
                        TotalCount: letters.length,
                    },
                ],
            });
        if (url.pathname.endsWith('/Exchange.asmx')) {
            written.push(req.body!);
            const found = soap.find(([marker]) => req.body!.includes(marker));
            if (!found) throw new Error(`Unknown SOAP: ${req.body!.slice(0, 300)}`);
            return found[1](req.body!);
        }
        const action = url.searchParams.get('action');
        if (action) {
            const data = req.body || decodeURIComponent(req.headers!['X-OWA-UrlPostData']);
            const operation = operations[action];
            if (!operation) throw new Error(`Unknown operation: ${action}`);
            return operation(JSON.parse(data).Body);
        }
        return reply('');
    }

    const connection = connect([]);
    connection.cookies.mockResolvedValue([{ domain: 'mail.example.org', value: 'canary' }]);
    send.mockImplementation(async (_session, req) => {
        req.onResponse?.();
        return answer(req);
    });
    return { client: connection.client, written };
}
