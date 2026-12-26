// Mail operations over the OWA session: folders, conversations, messages, search, marks, moves, send.
// One `MailClient` binds the transport; the individual operations stay pure functions over it.
import { randomUUID } from 'node:crypto';

import { jsonObject } from './boundedJson';
import { OwaError } from './errors';
import { parseOwaJson } from './json';
import {
    conversationPage,
    folderCounts,
    foldersIn,
    messagesIn,
    type MoveOutcome,
    moveResults,
    responseBody,
    responseError,
    responseItems,
    searchResults,
    threadOf,
    updatedRefs,
} from './mailParsers';
import {
    findConversationPayload,
    getConversationItemsPayload,
    getFolderPayload,
    getItemPayload,
    type MailField,
    moveItemsPayload,
    SYSTEM_FOLDERS,
    updateItemsPayload,
} from './mailPayloads';
import {
    endSearchPayload,
    executeSearchPayload,
    type SearchQueryInput,
    startSearchPayload,
} from './mailSearchPayloads';
import { createMessageSoap, MailSendRejected, type OutgoingMail, sendResult } from './mailSendSoap';
import { isAttachmentLogin, type MailTransport } from './mailTransport';
import {
    type MailConversationPage,
    type MailFolder,
    type MailItemRef,
    type MailMessage,
    type MailSearchPage,
    type MailThread,
} from './mailTypes';

/** The message, conversation or folder no longer exists under this id. */
export class MailNotFound extends OwaError {}

const NOT_FOUND = new Set([
    'ErrorItemNotFound',
    'ErrorConversationNotFound',
    'ErrorFolderNotFound',
]);

function ensureOk(json: unknown, what: string, batch = false): void {
    const root = jsonObject(json);
    const body = responseBody(json);
    const failed =
        !root ||
        root.error ||
        body.error ||
        responseError(body) ||
        responseError(jsonObject(body.SearchResults) ?? {}) ||
        (!batch && responseItems(json).some(responseError));
    if (!failed) return;
    const codes = [responseError(body), ...(batch ? [] : responseItems(json).map(responseError))];
    if (codes.some((code) => code && NOT_FOUND.has(code)))
        throw new MailNotFound('server', 'The mail item no longer exists.', undefined, what);
    throw new OwaError('server', 'Exchange rejected the mail operation.', undefined, what);
}

// A missing optional system folder is recoverable. Transport and throttling
// failures must stop the fallback immediately, even after partial success.
function checkFolderFailure(error: unknown) {
    if (
        error instanceof OwaError &&
        (error.kind !== 'server' ||
            error.status === 429 ||
            error.status === 503 ||
            error.retryAt !== undefined)
    )
        throw error;
}

export interface MailClient {
    folders(): Promise<MailFolder[]>;
    conversations(
        folder: string | undefined,
        cursor: string | undefined,
        unreadOnly: boolean,
        count: number,
    ): Promise<MailConversationPage>;
    thread(conversationId: string, maxItems: number, includeDeleted?: boolean): Promise<MailThread>;
    message(ref: MailItemRef): Promise<MailMessage | undefined>;
    updateItems(
        targets: MailItemRef[],
        update: { field: MailField; isRead?: boolean; flagged?: boolean },
    ): Promise<MailItemRef[]>;
    moveItems(refs: MailItemRef[], toFolder: string | undefined): Promise<MoveOutcome[]>;
    search(
        query: SearchQueryInput,
        offset: number,
        count: number,
        sessionId?: string,
    ): Promise<{ page: MailSearchPage; sessionId: string }>;
    endSearch(sessionId: string): Promise<void>;
    attachment(id: string): Promise<Buffer>;
    saveDraft(outgoing: OutgoingMail): Promise<void>;
    send(outgoing: OutgoingMail): Promise<void>;
}

export function createMailClient(transport: MailTransport): MailClient {
    return {
        folders,
        conversations: listConversations,
        thread: readThread,
        message: readMessage,
        updateItems,
        moveItems,
        search: searchMail,
        endSearch,
        attachment: downloadAttachment,
        saveDraft: (outgoing) => sendMail(outgoing, 'draft'),
        send: (outgoing) => sendMail(outgoing, 'send'),
    };

    async function folders(): Promise<MailFolder[]> {
        try {
            const res = await transport.sessionData();
            const list = foldersIn(parseOwaJson(res.text()));
            if (list.length) return list;
        } catch (e) {
            checkFolderFailure(e);
        }
        const zone = await transport.timeZone();
        const out: MailFolder[] = [];
        for (const system of SYSTEM_FOLDERS) {
            try {
                // eslint-disable-next-line no-await-in-loop -- One folder per request keeps a missing folder from failing the rest.
                const res = await transport.serviceJson(
                    'GetFolder',
                    getFolderPayload(system, zone),
                );
                const json = parseOwaJson(res.text());
                ensureOk(json, 'GetFolder');
                out.push(...folderCounts(json).map((f) => ({ ...f, distinguishedId: system })));
            } catch (e) {
                checkFolderFailure(e);
            }
        }
        if (!out.length) throw new OwaError('server', 'No folder information returned.');
        return out;
    }

    async function listConversations(
        folder: string | undefined,
        cursor: string | undefined,
        unreadOnly: boolean,
        count: number,
    ): Promise<MailConversationPage> {
        const zone = await transport.timeZone();
        const res = await transport.serviceJson(
            'FindConversation',
            findConversationPayload(folder, cursor, unreadOnly, count, zone),
        );
        const json = parseOwaJson(res.text());
        ensureOk(json, 'FindConversation');
        return conversationPage(json, count);
    }

    async function readThread(
        conversationId: string,
        maxItems: number,
        includeDeleted?: boolean,
    ): Promise<MailThread> {
        const zone = await transport.timeZone();
        const res = await transport.serviceJson(
            'GetConversationItems',
            getConversationItemsPayload(conversationId, maxItems, zone, includeDeleted),
        );
        const json = parseOwaJson(res.text());
        ensureOk(json, 'GetConversationItems');
        return threadOf(json, conversationId);
    }

    async function readMessage(ref: MailItemRef): Promise<MailMessage | undefined> {
        const zone = await transport.timeZone();
        const res = await transport.serviceJson('GetItem', getItemPayload(ref, zone));
        const json = parseOwaJson(res.text());
        ensureOk(json, 'GetItem');
        const items = messagesIn(json);
        if (items.length > 1 || (items[0] && items[0].ref.id !== ref.id))
            throw new OwaError('server', 'Unexpected message.');
        return items[0];
    }

    async function updateItems(
        targets: MailItemRef[],
        update: { field: MailField; isRead?: boolean; flagged?: boolean },
    ): Promise<MailItemRef[]> {
        const zone = await transport.timeZone();
        const res = await transport.serviceJson(
            'UpdateItem',
            updateItemsPayload(targets, update, zone),
        );
        const json = parseOwaJson(res.text());
        ensureOk(json, 'UpdateItem', true);
        return updatedRefs(json, targets);
    }

    async function moveItems(
        refs: MailItemRef[],
        toFolder: string | undefined,
    ): Promise<MoveOutcome[]> {
        const zone = await transport.timeZone();
        const res = await transport.serviceJson('MoveItem', moveItemsPayload(refs, toFolder, zone));
        const json = parseOwaJson(res.text());
        ensureOk(json, 'MoveItem', true);
        return moveResults(json, refs.length);
    }

    async function searchMail(
        query: SearchQueryInput,
        offset: number,
        count: number,
        sessionId?: string,
    ): Promise<{ page: MailSearchPage; sessionId: string }> {
        const zone = await transport.timeZone();
        const id = sessionId ?? randomUUID();
        if (!sessionId) {
            const started = await transport.serviceJson(
                'StartSearchSession',
                startSearchPayload(id, query.folder, zone),
            );
            ensureOk(parseOwaJson(started.text()), 'StartSearchSession');
        }
        let keepOpen = false;
        try {
            const res = await transport.serviceJson(
                'ExecuteSearch',
                executeSearchPayload(id, query, offset, count, zone),
            );
            const json = parseOwaJson(res.text());
            ensureOk(json, 'ExecuteSearch');
            const page = searchResults(json, offset);
            keepOpen = page.moreAvailable && page.rowCount > 0;
            return { page, sessionId: id };
        } finally {
            // End unsuccessful and completed searches without replacing the original result.
            if (!keepOpen) await endSearch(id).catch(() => {});
        }
    }

    async function endSearch(sessionId: string): Promise<void> {
        const zone = await transport.timeZone();
        const res = await transport.serviceJson(
            'EndSearchSession',
            endSearchPayload(sessionId, zone),
        );
        parseOwaJson(res.text());
    }

    async function downloadAttachment(id: string): Promise<Buffer> {
        const res = await transport.attachment(id);
        if (res.status !== 200)
            throw new OwaError('server', `GetFileAttachment: HTTP ${res.status}`, res.status);
        if (isAttachmentLogin(res))
            throw new OwaError('auth', 'OWA sign-in required for attachment.');
        return res.body;
    }

    async function sendMail(outgoing: OutgoingMail, disposition: 'draft' | 'send'): Promise<void> {
        const res = await transport.sendMessage(createMessageSoap(outgoing, disposition));
        // SendAndSaveCopy can succeed without returning the created ItemId.
        const result = res.status === 200 ? sendResult(res.text()) : 'unknown';
        if (result === 'rejected')
            throw new MailSendRejected('server', 'Exchange rejected the email.', res.status);
        if (result !== 'confirmed')
            throw new OwaError('server', 'Exchange did not confirm sending the email.', res.status);
    }
}
