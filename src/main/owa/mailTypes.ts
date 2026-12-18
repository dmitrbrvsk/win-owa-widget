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
}

export interface MailMessage {
    ref: MailItemRef;
    conversationId?: string;
    parentFolderId?: string;
    itemClass: string;
    subject: string;
    from?: MailAddress;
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
    preview: string;
    attachments: MailAttachmentInfo[];
    categories: string[];
    isFlagged: boolean;
    isProtected: boolean;
}

export interface MailThread {
    id: string;
    messages: MailMessage[];
    totalMessageCount: number;
}

export interface MailConversationPage {
    conversations: MailConversation[];
    totalInView?: number;
    hasMore: boolean;
    nextCursor?: string;
}

export interface MailSearchFilter {
    text: string;
    scope: 'mailbox' | 'folder';
    folderId?: string;
    from: string[];
    hasAttachments?: boolean;
    receivedFrom?: string;
    receivedTo?: string;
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
    conversations: MailConversation[];
    moreAvailable: boolean;
    searchTerms: string[];
    refiners: MailSearchRefiner[];
    offset: number;
}

export interface MailItemTarget extends MailItemRef {
    itemClass: string;
}

export interface MailOutgoing {
    kind: 'new' | 'reply' | 'reply_all' | 'forward';
    reference?: MailItemRef;
    to: string[];
    cc: string[];
    subject: string;
    body: string;
}

export interface MailSendResult {
    /** Id of the saved copy (sent item or draft), when the server reported it. */
    ref?: MailItemRef;
    sent: boolean;
}
