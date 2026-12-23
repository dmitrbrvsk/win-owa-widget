// Zod input schemas and descriptions for the mail MCP tools.
import { z } from 'zod';

const accountId = z
    .string()
    .max(100)
    .optional()
    .describe(
        'Session account_id from get_status.mail_accounts. Required for new mail with multiple sending accounts.',
    );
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
    prepare_meeting: z.strictObject({
        event_id: z.string().min(1).max(200),
        query: z.string().min(2).max(100).optional(),
        limit: z.number().int().min(1).max(5).optional(),
    }),
    find_commitments: z.strictObject({
        from: z.string().min(10).max(40).optional(),
        to: z.string().min(10).max(40).optional(),
        cursor,
        account_id: accountId,
    }),
    get_mail_digest: z.strictObject({
        limit: z.number().int().min(1).max(30).optional(),
        awaiting_days: z.number().int().min(1).max(30).optional(),
        account_id: accountId,
    }),
    list_mail_folders: z.strictObject({
        account_id: accountId,
        limit: z.number().int().min(1).max(100).optional(),
        cursor,
    }),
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
        folder: folder.describe(
            'Defaults to the inbox only. Use all for the whole mailbox, a folder alias or a folder_id.',
        ),
        only,
        limit: z.number().int().min(1).max(50).optional(),
        cursor,
        account_id: accountId,
    }),
    get_mail_thread: z.strictObject({
        cursor,
        thread_id: z.string().min(1).max(200),
        max_messages: z.number().int().min(1).max(20).optional(),
        account_id: accountId,
    }),
    get_mail_message: z.strictObject({
        text_offset: z.number().int().min(0).optional(),
        attachment_offset: z.number().int().min(0).optional(),
        message_id: z.string().min(1).max(300),
        account_id: accountId,
    }),
    get_mail_attachment: z.strictObject({
        attachment_id: z.string().min(1).max(400),
        offset: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe('Byte offset from next_offset, starting at zero.'),
        account_id: accountId,
    }),
    prepare_mail: z.strictObject({
        kind: z.enum(['new', 'reply', 'reply_all', 'forward']),
        message_id: z.string().max(300).optional(),
        to: z.array(z.string().max(256)).max(100).optional(),
        cc: z.array(z.string().max(256)).max(100).optional(),
        subject: z.string().max(255).optional(),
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
    prepare_meeting:
        'Gather mail context for an event_id from list_events or get_morning_briefing. Search the meeting mailbox over 30 days by title or alternative query keywords. Summarize relevant excerpts with sources. Requires titles and mail read.',
    find_commitments:
        'Find possible promises to reply or act in Sent Items in Russian or English. The default period starts Monday and applies to sent dates. Check sender_verified. Pass next_cursor alone as cursor. Cite recipients and excerpts. Verify completion separately. Requires mail read.',
    get_mail_digest:
        'Unread mail from people, conversations waiting for a reply and grouped system senders in the inbox. Requires the mail read permission.',
    list_mail_folders:
        'Mail folders with unread and total counts. Pass next_cursor as cursor for the next page (up to 100 folders). Requires the mail read permission.',
    list_mail:
        'Conversations in a folder, newest first. Pass next_cursor as cursor to keep the folder and filters. Requires the mail read permission.',
    search_mail:
        'Search conversations by text, sender, date and attachments. Searches only the inbox unless folder is set; use folder all for the whole mailbox. Pass next_cursor as cursor to continue the search. Requires the mail read permission.',
    get_mail_thread:
        'Messages of one conversation with text bodies and attachment names. Keep thread_id and pass next_cursor as cursor. For truncated text or more attachments use get_mail_message. Requires the mail read permission.',
    get_mail_message:
        'One message with headers, text and attachments. Use the returned message_id and pass next_text_offset as text_offset or next_attachment_offset as attachment_offset. Requires the mail read permission.',
    get_mail_attachment:
        'Download a base64 chunk. Repeat with next_offset as offset until truncated is false. Requires the attachments permission.',
    prepare_mail:
        'Prepare and send a new message, reply, reply-all or forward. The user confirms sending in a native dialog first; nothing is sent before that. Requires the mail send permission.',
    set_mail_read: 'Mark conversations read or unread. Requires the mark permission.',
    move_mail: 'Move conversations to another folder. Requires the arrange permission.',
    set_mail_flag: 'Flag or unflag conversations. Requires the arrange permission.',
};
