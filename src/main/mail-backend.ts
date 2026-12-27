// What the mail window's session needs from a mailbox.
import { type AutoReply } from '../shared/auto-reply';
import {
    type MailEdit,
    type MailFilter,
    type MailFolderView,
    type MailMessage,
    type MailPage,
    type MailThreadView,
} from '../shared/mail';
import { type MailItemRef } from '../shared/mail-fields';
import { type ChangedRefs } from '../shared/mail-undo';

import { type MessageHandle } from './mcp/mail-handles';
import { type MailDraft as OutgoingDraft } from './mail-confirm';

export interface MailBackend {
    change(refs: MailItemRef[], edit: MailEdit, check: () => void): Promise<ChangedRefs>;
    folders(): Promise<MailFolderView[]>;
    list(folder: string, query: string, cursor?: string, filter?: MailFilter): Promise<MailPage>;
    thread(id: string, includeDeleted: boolean): Promise<MailThreadView>;
    expand(id: string): Promise<MailMessage>;
    attachment(id: string, check: () => void): Promise<Buffer>;
    mailInbox: (offset: number) => Promise<MailPage>;
    mailMessage: (id: string) => Promise<MailMessage>;
    original(id: string): Promise<MessageHandle>;
    sendMail: (input: OutgoingDraft, beforeSend: () => void) => Promise<void>;
    autoReply: () => Promise<AutoReply>;
    disableAutoReply: (beforeWrite: () => void) => Promise<void>;
}
export interface MailContext {
    key: string;
    label: string;
    backend: MailBackend;
    check: () => void;
}
/** Work done with the mailbox of one request. */
export type MailJob<T> = (ctx: MailContext) => Promise<T>;
