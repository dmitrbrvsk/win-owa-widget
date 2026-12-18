// Zod input schemas and descriptions for the mail MCP tools.
import { z } from 'zod';

const accountId = z
    .string()
    .max(100)
    .optional()
    .describe('Optional account id for a multi-account setup.');
const folder = z
    .string()
    .max(200)
    .optional()
    .describe(
        'Folder alias (inbox, sent, drafts, deleted, junk, archive) or a folder_id from list_mail_folders.',
    );
const only = z.enum(['people', 'systems', 'awaiting_reply']).optional();
const cursor = z.string().max(200).optional();
const threadIds = z.array(z.string().min(1).max(200)).min(1).max(50);

export const mailSchemas = {
    get_mail_digest: z.strictObject({
        limit: z.number().int().min(1).max(30).optional(),
        awaiting_days: z.number().int().min(1).max(30).optional(),
        account_id: accountId,
    }),
    list_mail_folders: z.strictObject({ account_id: accountId }),
    list_mail: z.strictObject({
        folder,
        unread_only: z.boolean().optional(),
        only,
        since: z.string().max(40).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        cursor,
        account_id: accountId,
    }),
    search_mail: z.strictObject({
        query: z.string().max(200).optional(),
        from: z.array(z.string().max(256)).max(20).optional(),
        since: z.string().max(40).optional(),
        until: z.string().max(40).optional(),
        has_attachments: z.boolean().optional(),
        folder,
        only,
        limit: z.number().int().min(1).max(50).optional(),
        cursor,
        account_id: accountId,
    }),
    get_mail_thread: z.strictObject({
        thread_id: z.string().min(1).max(200),
        max_messages: z.number().int().min(1).max(20).optional(),
        account_id: accountId,
    }),
    get_mail_message: z.strictObject({
        message_id: z.string().min(1).max(300),
        account_id: accountId,
    }),
    get_mail_attachment: z.strictObject({
        attachment_id: z.string().min(1).max(400),
        account_id: accountId,
    }),
    prepare_mail: z.strictObject({
        kind: z.enum(['new', 'reply', 'reply_all', 'forward']),
        message_id: z.string().max(300).optional(),
        to: z.array(z.string().max(256)).max(100).optional(),
        cc: z.array(z.string().max(256)).max(100).optional(),
        subject: z.string().max(300).optional(),
        body: z.string().min(1).max(20_000),
        account_id: accountId,
    }),
    set_mail_read: z.strictObject({
        thread_ids: threadIds,
        read: z.boolean(),
        account_id: accountId,
    }),
    move_mail: z.strictObject({
        thread_ids: threadIds,
        folder: z.string().min(1).max(200),
        account_id: accountId,
    }),
    set_mail_flag: z.strictObject({
        thread_ids: threadIds,
        flagged: z.boolean(),
        account_id: accountId,
    }),
};

export const mailDescriptions = {
    get_mail_digest:
        'Unread mail from people, conversations waiting for a reply and grouped system senders in the inbox. Requires the mail read permission.',
    list_mail_folders:
        'Mail folders of the mailbox with unread and total counts. Requires the mail read permission.',
    list_mail:
        'Conversations in a folder, newest first, with optional filters. Requires the mail read permission.',
    search_mail:
        'Search conversations by text, sender, date and attachments. Requires the mail read permission.',
    get_mail_thread:
        'Messages of one conversation with text bodies and attachment names. Requires the mail read permission.',
    get_mail_message:
        'One message by its temporary id: headers, text and attachments. Requires the mail read permission.',
    get_mail_attachment:
        'Download an attachment, base64 in chunks. Requires the attachments permission.',
    prepare_mail:
        'Prepare and send a new message, reply, reply-all or forward. The user confirms sending in a native dialog first; nothing is sent before that. Requires the mail send permission.',
    set_mail_read: 'Mark conversations read or unread. Requires the mark permission.',
    move_mail: 'Move conversations to another folder. Requires the arrange permission.',
    set_mail_flag: 'Flag or unflag conversations. Requires the arrange permission.',
};
