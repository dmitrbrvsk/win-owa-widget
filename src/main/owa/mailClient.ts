// Mail operations over the OWA session: folders, conversations, messages, search, marks, moves, send.
// One `MailClient` binds the transport; the individual operations stay pure functions over it.
import { randomUUID } from 'node:crypto';

import { OwaError } from './http';
import { parseOwaJson } from './json';
import {
    conversationPage,
    folderCounts,
    foldersIn,
    messagesIn,
    type MoveOutcome,
    moveResults,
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
import { createMessageSoap, type OutgoingMail } from './mailSendSoap';
import { type MailTransport } from './mailTransport';
import {
    type MailConversationPage,
    type MailFolder,
    type MailItemRef,
    type MailMessage,
    type MailSearchPage,
    type MailThread,
} from './mailTypes';

export function mailErrorCode(json: unknown): string | undefined {
    const root = json && typeof json === 'object' ? (json as Record<string, unknown>) : undefined;
    const body =
        root && typeof root.Body === 'object' ? (root.Body as Record<string, unknown>) : undefined;
    const messages =
        body && typeof body.ResponseMessages === 'object'
            ? (body.ResponseMessages as Record<string, unknown>).Items
            : undefined;
    const first =
        Array.isArray(messages) && messages[0] && typeof messages[0] === 'object'
            ? (messages[0] as Record<string, unknown>)
            : undefined;
    const code = typeof first?.ResponseCode === 'string' ? first.ResponseCode : undefined;
    if (code && code !== 'NoError') return code;
    if (first?.ResponseClass === 'Error') return code ?? 'Error';
    const fault = root && typeof root.error === 'object' ? root.error : undefined;
    return fault ? 'ServerError' : undefined;
}

function ensureOk(json: unknown, what: string): void {
    const code = mailErrorCode(json);
    if (code) throw new OwaError('server', `Exchange: ${code}`, undefined, what);
}

export interface MailClient {
    folders(): Promise<MailFolder[]>;
    conversations(
        folder: string | undefined,
        cursor: string | undefined,
        unreadOnly: boolean,
        count: number,
    ): Promise<MailConversationPage>;
    thread(conversationId: string, maxItems: number): Promise<MailThread>;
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
    send(outgoing: OutgoingMail): Promise<MailItemRef | undefined>;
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
        send: sendMail,
    };

    async function folders(): Promise<MailFolder[]> {
        try {
            const res = await transport.sessionData();
            const list = foldersIn(parseOwaJson(res.text()));
            if (list.length) return list;
        } catch (e) {
            if (e instanceof OwaError && (e.kind === 'auth' || e.kind === 'network')) throw e;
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
                out.push(...folderCounts(json));
            } catch (e) {
                if (e instanceof OwaError && (e.kind === 'auth' || e.kind === 'network')) throw e;
            }
        }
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

    async function readThread(conversationId: string, maxItems: number): Promise<MailThread> {
        const zone = await transport.timeZone();
        const res = await transport.serviceJson(
            'GetConversationItems',
            getConversationItemsPayload(conversationId, maxItems, zone),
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
        return messagesIn(json)[0];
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
        ensureOk(json, 'UpdateItem');
        const refs = updatedRefs(json);
        return refs.length === targets.length ? refs : targets;
    }

    async function moveItems(
        refs: MailItemRef[],
        toFolder: string | undefined,
    ): Promise<MoveOutcome[]> {
        const zone = await transport.timeZone();
        const res = await transport.serviceJson('MoveItem', moveItemsPayload(refs, toFolder, zone));
        return moveResults(parseOwaJson(res.text()), refs.length);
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
        const res = await transport.serviceJson(
            'ExecuteSearch',
            executeSearchPayload(id, query, offset, count, zone),
        );
        const json = parseOwaJson(res.text());
        ensureOk(json, 'ExecuteSearch');
        return { page: searchResults(json, offset), sessionId: id };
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
        if (res.status < 200 || res.status >= 300)
            throw new OwaError('server', `GetFileAttachment: HTTP ${res.status}`, res.status);
        return res.body;
    }

    async function sendMail(outgoing: OutgoingMail): Promise<MailItemRef | undefined> {
        const res = await transport.sendMessage(createMessageSoap(outgoing));
        const xml = res.text();
        const code = ewsResponseCode(xml);
        if (code && code !== 'NoError') throw new OwaError('server', `Exchange: ${code}`);
        return createdItemRef(xml);
    }
}

function ewsResponseCode(xml: string): string | undefined {
    return /<t:ResponseCode>([^<]+)<\/t:ResponseCode>/.exec(xml)?.[1];
}

function createdItemRef(xml: string): MailItemRef | undefined {
    const match = /<t:ItemId Id="([^"]+)"(?: ChangeKey="([^"]+)")?/.exec(xml);
    if (!match) return undefined;
    return match[2] ? { id: match[1], changeKey: match[2] } : { id: match[1] };
}
