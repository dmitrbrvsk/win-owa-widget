// OWA service.svc search requests: a search session and its pages. Pure builders.
import { parseBound } from '../../shared/mcp-args';

import { distinguished, folderBase, propertyUri, WHOLE_MAILBOX } from './mail-payloads';
import { header } from './payloads';

function searchScope(folder: string | undefined) {
    const target =
        folder === WHOLE_MAILBOX ? distinguished(WHOLE_MAILBOX) : folderBase(folder || 'inbox');
    return [
        {
            __type: 'PrimaryMailboxSearchScopeType:#Exchange',
            FolderScope: { __type: 'SearchFolderScopeType:#Exchange', BaseFolderId: target },
        },
    ];
}

export function startSearchPayload(
    sessionId: string,
    folder: string | undefined,
    timeZoneId: string,
) {
    return {
        __type: 'StartSearchSessionJsonRequest:#Exchange',
        Header: header('Exchange2013', timeZoneId),
        Body: {
            __type: 'StartSearchSessionRequest:#Exchange',
            SearchSessionId: sessionId,
            WarmupOptions: 16_777_215,
            SuggestionTypes: 1,
            SearchScope: searchScope(folder),
            IdFormat: 'EwsId',
            ApplicationId: 'Owa',
        },
    };
}

export function endSearchPayload(sessionId: string, timeZoneId: string) {
    return {
        __type: 'EndSearchSessionJsonRequest:#Exchange',
        Header: header('Exchange2013', timeZoneId),
        Body: { __type: 'EndSearchSessionRequest:#Exchange', SearchSessionId: sessionId },
    };
}

function kqlSender(address: string) {
    return `from:"${address.replaceAll('"', '')}"`;
}

// A bare until day includes that local day. An explicit timestamp is an exclusive bound.
export function searchBounds(from?: string, to?: string) {
    const start = from === undefined ? undefined : parseBound(from, 'since');
    const end = to === undefined ? undefined : parseBound(to, 'until', true);
    if (start !== undefined && end !== undefined && end <= start)
        throw new Error('Empty mail search range');
    return { start, end };
}

function restriction(from: string | undefined, to: string | undefined) {
    const items: Array<Record<string, unknown>> = [];
    const condition = (type: string, value: string) => ({
        __type: `${type}:#Exchange`,
        Item: propertyUri('DateTimeReceived'),
        FieldURIOrConstant: {
            __type: 'FieldURIOrConstantType:#Exchange',
            Item: { __type: 'Constant:#Exchange', Value: value },
        },
    });
    const { start, end } = searchBounds(from, to);
    if (end !== undefined) items.push(condition('IsLessThan', new Date(end).toISOString()));
    if (start !== undefined)
        items.push(condition('IsGreaterThanOrEqualTo', new Date(start).toISOString()));
    if (!items.length) return null;
    return {
        __type: 'RestrictionType:#Exchange',
        Item: items.length === 1 ? items[0] : { __type: 'And:#Exchange', Items: items },
    };
}

export interface SearchQueryInput {
    text: string;
    folder?: string;
    from: string[];
    hasAttachments?: boolean;
    receivedFrom?: string;
    receivedTo?: string;
}

function queryText(q: SearchQueryInput): string {
    const parts: string[] = [];
    const text = q.text.trim();
    if (text) parts.push(text);
    const senders = q.from.map(kqlSender);
    if (senders.length === 1) parts.push(senders[0]);
    else if (senders.length > 1) parts.push(`(${senders.join(' OR ')})`);
    if (q.hasAttachments !== undefined) parts.push(`hasattachment:${q.hasAttachments}`);
    return parts.length ? parts.join(' ') : 'received>=1900-01-01';
}

export function executeSearchPayload(
    sessionId: string,
    query: SearchQueryInput,
    offset: number,
    count: number,
    timeZoneId: string,
) {
    const refiners =
        query.hasAttachments === undefined
            ? null
            : [
                  {
                      __type: 'DynamicRefinerQueryType:#Exchange',
                      RefinerQuery: `ShallowRefiner::SearchScope:hasattachment:${query.hasAttachments}`,
                  },
              ];
    return {
        __type: 'ExecuteSearchJsonRequest:#Exchange',
        Header: header('V2016_06_15', timeZoneId),
        Body: {
            __type: 'ExecuteSearchRequest:#Exchange',
            ApplicationId: 'Owa',
            SearchSessionId: sessionId,
            SearchScope: searchScope(query.folder),
            Query: queryText(query),
            SearchRefiners: refiners,
            SearchRestrictions: restriction(query.receivedFrom, query.receivedTo),
            IdFormat: 'EwsId',
            RetrieveRefiners: offset === 0,
            MaxRefinersCountPerRefinerType: 5,
            ItemTypes: 'MailConversations',
            ResultRowOffset: offset,
            ResultRowCount: count,
            MaxResultsCountHint: 250,
            MaxPreviewLength: 60,
            PropertySetName: 'Owa16',
            SortOrder: 'DateTime',
            IncludeDeleted: true,
            Scenario: 'MailSearch',
        },
    };
}
