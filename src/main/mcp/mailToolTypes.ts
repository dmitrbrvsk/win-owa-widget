// Dependencies of the MCP mail tools: all Exchange work is injected, tools stay testable.
import { type MoveOutcome } from '../owa/mailParsers';
import { type MailField } from '../owa/mailPayloads';
import { type SearchQueryInput } from '../owa/mailSearchPayloads';
import { type OutgoingMail } from '../owa/mailSendSoap';
import {
    type MailConversationPage,
    type MailFolder,
    type MailItemRef,
    type MailMessage,
    type MailSearchPage,
    type MailThread,
} from '../owa/mailTypes';

import { type ActiveCheck } from './toolTypes';

export interface MailSearchResult {
    page: MailSearchPage;
    sessionId: string;
}

export interface MailSendOutcome {
    sent: boolean;
    cancelled?: boolean;
    duplicate?: boolean;
}

export interface MailToolDeps {
    folders: (accountId?: string) => Promise<MailFolder[]>;
    conversations: (
        folder: string | undefined,
        cursor: string | undefined,
        unreadOnly: boolean,
        count: number,
        accountId?: string,
    ) => Promise<MailConversationPage>;
    thread: (conversationId: string, maxItems: number, accountId?: string) => Promise<MailThread>;
    message: (ref: MailItemRef, accountId?: string) => Promise<MailMessage | undefined>;
    updateItems: (
        targets: MailItemRef[],
        update: { field: MailField; isRead?: boolean; flagged?: boolean },
        accountId?: string,
    ) => Promise<MailItemRef[]>;
    moveItems: (
        refs: MailItemRef[],
        toFolder: string | undefined,
        accountId?: string,
    ) => Promise<MoveOutcome[]>;
    search: (
        query: SearchQueryInput,
        offset: number,
        count: number,
        accountId?: string,
        sessionId?: string,
    ) => Promise<MailSearchResult>;
    attachment: (id: string, accountId?: string) => Promise<Buffer>;
    send: (
        outgoing: OutgoingMail,
        accountId: string | undefined,
        check: ActiveCheck,
    ) => Promise<MailSendOutcome>;
}

export type { OutgoingMail };
