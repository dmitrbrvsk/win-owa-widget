// OWA service.svc request bodies for folders, lists, reading, marks and moves. Pure builders.
import { type MailFilter, type MailMark } from '../../shared/mail';

import { type MailItemRef } from './mail-types';
import { header } from './payloads';

export const SYSTEM_FOLDERS = [
    'inbox',
    'drafts',
    'sentitems',
    'deleteditems',
    'junkemail',
    'archive',
] as const;
export type SystemFolder = (typeof SYSTEM_FOLDERS)[number];

const ALIASES: Record<string, SystemFolder> = {
    inbox: 'inbox',
    sent: 'sentitems',
    sentitems: 'sentitems',
    drafts: 'drafts',
    deleted: 'deleteditems',
    deleteditems: 'deleteditems',
    junk: 'junkemail',
    junkemail: 'junkemail',
    archive: 'archive',
};

export function propertyUri(field: string) {
    return { __type: 'PropertyUri:#Exchange', FieldURI: field };
}

export function distinguished(id: SystemFolder | typeof WHOLE_MAILBOX) {
    return { __type: 'DistinguishedFolderId:#Exchange', Id: id };
}

/** Search scope covering every folder of the mailbox. Not a target for lists or moves. */
export const WHOLE_MAILBOX = 'msgfolderroot';

/** A folder argument: system alias, otherwise an Exchange folder id. */
export function folderTarget(raw = 'inbox'): string {
    const key = raw.trim().toLowerCase();
    return Object.hasOwn(ALIASES, key) ? ALIASES[key] : raw;
}

export function folderBase(raw: string | undefined) {
    const target = folderTarget(raw);
    return (SYSTEM_FOLDERS as readonly string[]).includes(target)
        ? distinguished(target as SystemFolder)
        : { __type: 'FolderId:#Exchange', Id: target };
}

export function getFolderPayload(id: SystemFolder, timeZoneId: string) {
    return {
        __type: 'GetFolderJsonRequest:#Exchange',
        Header: header('Exchange2013', timeZoneId),
        Body: {
            __type: 'GetFolderRequest:#Exchange',
            FolderShape: {
                __type: 'FolderResponseShape:#Exchange',
                BaseShape: 'IdOnly',
                AdditionalProperties: [
                    propertyUri('UnreadCount'),
                    propertyUri('TotalCount'),
                    propertyUri('DisplayName'),
                ],
            },
            FolderIds: [distinguished(id)],
            ShapeName: null,
        },
    };
}

function seekPaging(after: string, keyField: string, count: number) {
    return {
        __type: 'SeekToConditionPageView:#Exchange',
        BasePoint: 'Beginning',
        Condition: {
            __type: 'RestrictionType:#Exchange',
            Item: {
                __type: 'IsEqualTo:#Exchange',
                Item: propertyUri(keyField),
                FieldURIOrConstant: {
                    __type: 'FieldURIOrConstantType:#Exchange',
                    Item: { __type: 'Constant:#Exchange', Value: after },
                },
            },
        },
        MaxEntriesReturned: count,
    };
}

function firstPage(count: number) {
    return {
        __type: 'IndexedPageView:#Exchange',
        BasePoint: 'Beginning',
        Offset: 0,
        MaxEntriesReturned: count,
    };
}

function descending(fields: string[]) {
    return fields.map((field) => ({
        __type: 'SortResults:#Exchange',
        Order: 'Descending',
        Path: propertyUri(field),
    }));
}

const VIEW_FILTERS: Record<MailFilter, string> = {
    all: 'All',
    unread: 'Unread',
    attachments: 'HasAttachment',
    flagged: 'Flagged',
};

export function findConversationPayload(
    folder: string | undefined,
    cursor: string | undefined,
    filter: MailFilter,
    count: number,
    timeZoneId: string,
) {
    const target = folderTarget(folder);
    return {
        __type: 'FindConversationJsonRequest:#Exchange',
        Header: header('V2016_02_03', timeZoneId),
        Body: {
            __type: 'FindConversationRequest:#Exchange',
            ParentFolderId: {
                __type: 'TargetFolderId:#Exchange',
                BaseFolderId: folderBase(folder),
            },
            ConversationShape: {
                __type: 'ConversationResponseShape:#Exchange',
                BaseShape: 'IdOnly',
            },
            ShapeName:
                target === 'sentitems' ? 'ConversationSentItemsListView' : 'ConversationListView',
            Paging: cursor
                ? seekPaging(cursor, 'ConversationInstanceKey', count)
                : firstPage(count),
            ViewFilter: VIEW_FILTERS[filter],
            FocusedViewFilter: -1,
            SortOrder: descending([
                'ConversationLastDeliveryOrRenewTime',
                'ConversationLastDeliveryTime',
            ]),
        },
    };
}

const READING_SHAPE = {
    __type: 'ItemResponseShape:#Exchange',
    BaseShape: 'IdOnly',
    FilterHtmlContent: true,
    BlockExternalImagesIfSenderUntrusted: true,
    BlockContentFromUnknownSenders: false,
    AddBlankTargetToLinks: true,
    ClientSupportsIrm: true,
    InlineImageUrlTemplate:
        'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAEALAAAAAABAAEAAAIBTAA7',
    FilterInlineSafetyTips: true,
    MaximumBodySize: 2_097_152,
    MaximumRecipientsToReturn: 20,
    AdditionalProperties: ['ReplyTo', 'IsRead', 'Flag', 'ParentFolderId'].map(propertyUri),
    CssScopeClassName: 'rps_owaw',
};

export function getConversationItemsPayload(
    conversationId: string,
    maxItems: number,
    timeZoneId: string,
    includeDeleted = false,
) {
    return {
        __type: 'GetConversationItemsJsonRequest:#Exchange',
        Header: header('V2017_08_18', timeZoneId),
        Body: {
            __type: 'GetConversationItemsRequest:#Exchange',
            Conversations: [
                {
                    __type: 'ConversationRequestType:#Exchange',
                    ConversationId: { __type: 'ItemId:#Exchange', Id: conversationId },
                    SyncState: '',
                },
            ],
            ItemShape: {
                ...READING_SHAPE,
                ExcludeBindForInlineAttachments: true,
                CalculateOnlyFirstBody: true,
            },
            ShapeName: 'ItemPart',
            SortOrder: 'DateOrderDescending',
            MaxItemsToReturn: maxItems,
            ...(!includeDeleted && { FoldersToIgnore: [distinguished('deleteditems')] }),
        },
    };
}

function itemId(ref: MailItemRef) {
    return {
        __type: 'ItemId:#Exchange',
        Id: ref.id,
        ...(ref.changeKey ? { ChangeKey: ref.changeKey } : {}),
    };
}

export function getItemPayload(ref: MailItemRef, timeZoneId: string) {
    return {
        __type: 'GetItemJsonRequest:#Exchange',
        Header: header('V2017_08_18', timeZoneId),
        Body: {
            __type: 'GetItemRequest:#Exchange',
            // One more than a reply may address, so a longer list is still recognized as incomplete.
            ItemShape: { ...READING_SHAPE, MaximumRecipientsToReturn: 101 },
            ItemIds: [itemId(ref)],
            ShapeName: 'ItemNormalizedBody',
            InternetMessageId: null,
        },
    };
}

export type MailField = 'IsRead' | 'Flag';

export function mailMark(action: MailMark) {
    return action === 'read' || action === 'unread'
        ? { field: 'IsRead' as const, isRead: action === 'read' }
        : { field: 'Flag' as const, flagged: action === 'flag' };
}

export function updateItemsPayload(
    targets: MailItemRef[],
    update: { field: MailField; isRead?: boolean; flagged?: boolean },
    timeZoneId: string,
) {
    const { field } = update;
    const item =
        field === 'IsRead'
            ? { __type: 'Message:#Exchange', IsRead: update.isRead === true }
            : {
                  __type: 'Message:#Exchange',
                  Flag: {
                      __type: 'FlagType:#Exchange',
                      FlagStatus: update.flagged ? 'Flagged' : 'NotFlagged',
                  },
              };
    return {
        __type: 'UpdateItemJsonRequest:#Exchange',
        Header: header('Exchange2015', timeZoneId),
        Body: {
            __type: 'UpdateItemRequest:#Exchange',
            ItemChanges: targets.map((ref) => ({
                __type: 'ItemChange:#Exchange',
                Updates: [
                    {
                        __type: 'SetItemField:#Exchange',
                        Path: propertyUri(field),
                        Item: item,
                    },
                ],
                ItemId: itemId(ref),
            })),
            ConflictResolution: 'AlwaysOverwrite',
            ClientSupportsIrm: true,
            SendCalendarInvitationsOrCancellations: 'SendToNone',
            MessageDisposition: 'SaveOnly',
            SuppressReadReceipts: true,
            OutboundCharset: 'AlwaysUTF8',
        },
    };
}

export function moveItemsPayload(
    refs: MailItemRef[],
    toFolder: string | undefined,
    timeZoneId: string,
) {
    return {
        __type: 'MoveItemJsonRequest:#Exchange',
        Header: header('Exchange2013', timeZoneId),
        Body: {
            __type: 'MoveItemRequest:#Exchange',
            ItemIds: refs.map((ref) => ({ __type: 'ItemId:#Exchange', Id: ref.id })),
            ToFolderId: {
                __type: 'TargetFolderId:#Exchange',
                BaseFolderId: folderBase(toFolder),
            },
        },
    };
}
