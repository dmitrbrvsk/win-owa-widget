import { type CalendarEvent, type StatsRequest } from '../../shared/types';
import { type ToolContext } from './toolbox';
import { type Outbox } from '../outbox';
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

import { type MailChange, type MailDraft } from './mailConfirm';

export interface MailSearchResult {
    page: MailSearchPage;
    sessionId: string;
}

export interface MailToolDeps {
    ownEmail?: (accountId?: string) => Promise<string | undefined>;
    folders: (accountId?: string) => Promise<MailFolder[]>;
    conversations: (
        folder: string | undefined,
        cursor: string | undefined,
        unreadOnly: boolean,
        count: number,
        accountId?: string,
    ) => Promise<MailConversationPage>;
    thread: (
        conversationId: string,
        maxItems: number,
        accountId?: string,
        includeDeleted?: boolean,
    ) => Promise<MailThread>;
    message: (ref: MailItemRef, accountId?: string) => Promise<MailMessage | undefined>;
    updateItems: (
        targets: MailItemRef[],
        update: { field: MailField; isRead?: boolean; flagged?: boolean },
        accountId?: string,
        check?: () => void,
    ) => Promise<MailItemRef[]>;
    moveItems: (
        refs: MailItemRef[],
        toFolder: string | undefined,
        accountId?: string,
        check?: () => void,
    ) => Promise<MoveOutcome[]>;
    search: (
        query: SearchQueryInput,
        offset: number,
        count: number,
        accountId?: string,
        sessionId?: string,
    ) => Promise<MailSearchResult>;
    endSearch: (sessionId: string, accountId?: string) => Promise<void>;
    attachment: (id: string, accountId?: string) => Promise<Buffer>;
    approve: (
        change: MailChange | MailDraft,
        accountId: string | undefined,
        check: () => void,
    ) => Promise<void>;
    history?: (range: StatsRequest, id?: string) => Promise<CalendarEvent[]>;
    invite?: (
        args: Record<string, unknown>,
        ctx: ToolContext,
    ) => Promise<Record<string, unknown> | undefined>;
    outbox?: (id?: string) => Pick<Outbox, 'enqueue' | 'list' | 'cancel'>;
    saveDraft?: (outgoing: OutgoingMail, accountId?: string, check?: () => void) => Promise<void>;
    send: (outgoing: OutgoingMail, accountId?: string, check?: () => void) => Promise<void>;
}
