// Mail models shared by the Exchange mail layer and the MCP mail tools. Pure data, no I/O.
export interface MailFolder {
    id: string;
    /** Well-known name: inbox, drafts, sentitems, deleteditems, junkemail, archive. */
    distinguishedId?: string;
    name: string;
    parentId?: string;
    unreadCount: number;
    totalCount: number;
}

export interface MailAddress {
    name: string;
    email?: string;
}

export interface MailItemRef {
    id: string;
    changeKey?: string;
}

export interface MailAttachmentInfo {
    id: string;
    name: string;
    contentType: string;
    size: number;
    isInline: boolean;
    contentId?: string;
    isItemAttachment: boolean;
}

export interface MailConversation {
    id: string;
    topic: string;
    senders: string[];
    senderEmail?: string;
    preview: string;
    lastDelivery?: string;
    messageCount: number;
    unreadCount: number;
    hasAttachments: boolean;
    importance: string;
    isFlagged: boolean;
    isProtected: boolean;
    categories: string[];
    instanceKey?: string;
    itemRefs: MailItemRef[];
    invalidItemRefs?: boolean;
}

export interface MailMessage {
    ref: MailItemRef;
    conversationId?: string;
    parentFolderId?: string;
    itemClass: string;
    subject: string;
    from?: MailAddress;
    /** Empty when an explicit ReplyTo could not be resolved. */
    replyTo?: MailAddress[];
    to: MailAddress[];
    cc: MailAddress[];
    bcc: MailAddress[];
    hiddenRecipientCount: number;
    received?: string;
    sent?: string;
    isRead: boolean;
    isDraft: boolean;
    importance: string;
    bodyHtml?: string;
    bodyTruncated?: boolean;
    preview: string;
    attachments: MailAttachmentInfo[];
    attachmentsIncomplete?: boolean;
    categories: string[];
    isFlagged: boolean;
    isProtected: boolean;
}

export interface MailThread {
    id: string;
    messages: MailMessage[];
    totalMessageCount: number;
    incomplete?: boolean;
}

export interface MailConversationPage {
    conversations: MailConversation[];
    totalInView?: number;
    rowCount?: number;
    indexedOffset?: number;
    hasMore: boolean;
    nextCursor?: string;
}

export interface MailSearchRefiner {
    kind: 'sender' | 'folder' | 'attachments';
    name?: string;
    email?: string;
    folderId?: string;
    hasAttachment?: boolean;
    count: number;
}

export interface MailSearchPage {
    /** Exchange rows consumed before discarding malformed conversations. */
    rowCount: number;
    conversations: MailConversation[];
    moreAvailable: boolean;
    searchTerms: string[];
    refiners: MailSearchRefiner[];
    offset: number;
}
