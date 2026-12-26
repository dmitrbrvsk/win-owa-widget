export const MCP_CAPABILITIES = [
    'allowTitles',
    'allowDetails',
    'allowHistory',
    'allowPeople',
    'allowAvailability',
    'allowCreate',
    'allowEdit',
    'allowCancel',
    'allowRespond',
    'allowMailRead',
    'allowMailDraft',
    'allowMailSend',
    'allowMailOutbox',
    'allowMailMark',
    'allowMailArrange',
    'allowMailAttachments',
] as const;
export type McpCapability = (typeof MCP_CAPABILITIES)[number];

export interface McpAccess {
    enabled: boolean;
    allowTitles: boolean;
    /** Attendees, descriptions, locations and join links of meetings. */
    allowDetails?: boolean;
    /** Exchange calendar history for reports beyond the loaded event list. */
    allowHistory?: boolean;
    /** Address book lookups and profiles of people. */
    allowPeople?: boolean;
    /** Free/busy of other people through Exchange. */
    allowAvailability?: boolean;
    /** Creating meetings and sending invitations. */
    allowCreate?: boolean;
    /** Editing an individual appointment or occurrence organized by this user. */
    allowEdit?: boolean;
    /** Cancelling meetings the user organizes. */
    allowCancel?: boolean;
    /** Answering invitations. */
    allowRespond?: boolean;
    /** Reading mail: folders, conversations, messages and search. */
    allowMailRead?: boolean;
    /** Preparing emails; nothing is sent without a native confirmation. */
    allowMailSend?: boolean;
    /** Saving messages in Exchange Drafts. */
    allowMailDraft?: boolean;
    /** Inspecting and cancelling queued mail. Scheduling also requires sending. */
    allowMailOutbox?: boolean;
    /** Marking conversations read or unread. */
    allowMailMark?: boolean;
    /** Moving conversations between folders and flagging them. */
    allowMailArrange?: boolean;
    /** Downloading email and meeting attachments. */
    allowMailAttachments?: boolean;
}
export interface McpUiState {
    access: McpAccess;
    running: boolean;
    configuration: string;
    runtime?: 'standalone' | 'node';
    adapter?: { directory: string; installed: boolean };
    error?: 'unavailable';
    demo?: boolean;
}
export interface McpApi {
    getMcpState(): Promise<McpUiState>;
    /** Widening access requires native consent; reductions apply immediately. */
    setMcpAccess(access: McpAccess): Promise<McpUiState>;
}

export const MCP_TOOL_NAMES = [
    'get_status',
    'list_meetings',
    'get_meeting',
    'search_meetings',
    'get_morning_briefing',
    'search_meeting_context',
    'prepare_meeting',
    'find_commitments',
    'get_changes',
    'get_current_and_next',
    'list_events',
    'get_event_details',
    'find_people',
    'find_free_slots',
    'match_event',
    'get_schedule_stats',
    'find_events_with_person',
    'get_my_org',
    'get_person_profile',
    'create_meeting',
    'cancel_meeting',
    'respond_to_meeting',
    'get_mail_digest',
    'list_mail_folders',
    'list_mail',
    'search_mail',
    'get_mail_thread',
    'get_mail_message',
    'get_mail_attachment',
    'prepare_mail',
    'set_mail_read',
    'move_mail',
    'set_mail_flag',
    'reschedule_meeting',
    'find_unanswered_requests',
    'watch_free_slots',
    'update_meeting',
    'find_best_slots',
    'create_recurring_meeting',
    'resolve_calendar_conflicts',
    'create_all_day_event',
    'save_mail_draft',
    'schedule_mail',
    'create_meeting_from_mail',
    'get_outbox',
    'cancel_scheduled_mail',
    'catch_up',
    'get_weekly_review',
] as const;
export type McpToolName = (typeof MCP_TOOL_NAMES)[number];

/** Tools that change the calendar or mailbox (every one is confirmed natively first). */
export const MCP_WRITE_TOOLS = [
    'create_meeting',
    'cancel_meeting',
    'respond_to_meeting',
    'prepare_mail',
    'set_mail_read',
    'set_mail_flag',
    'move_mail',
    'reschedule_meeting',
    'watch_free_slots',
    'update_meeting',
    'create_recurring_meeting',
    'create_all_day_event',
    'save_mail_draft',
    'schedule_mail',
    'create_meeting_from_mail',
    'cancel_scheduled_mail',
] as const;

export function isMcpWriteTool(tool: string): boolean {
    return (MCP_WRITE_TOOLS as readonly string[]).includes(tool);
}

export type McpOptionalCapability = Exclude<McpCapability, 'allowTitles'>;

export const NO_MCP_CAPABILITIES: Record<McpOptionalCapability, boolean> = {
    allowDetails: false,
    allowHistory: false,
    allowEdit: false,
    allowMailDraft: false,
    allowMailOutbox: false,
    allowPeople: false,
    allowAvailability: false,
    allowCreate: false,
    allowCancel: false,
    allowRespond: false,
    allowMailRead: false,
    allowMailSend: false,
    allowMailMark: false,
    allowMailArrange: false,
    allowMailAttachments: false,
};

const ACCESS_KEYS = new Set(['enabled', ...MCP_CAPABILITIES]);

export function parseMcpAccess(raw: unknown): McpAccess {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new Error('Недопустимые разрешения MCP');
    const r = raw as Record<string, unknown>;
    if (
        typeof r.enabled !== 'boolean' ||
        typeof r.allowTitles !== 'boolean' ||
        Object.keys(r).some((k) => !ACCESS_KEYS.has(k))
    )
        throw new Error('Недопустимые разрешения MCP');
    const access: McpAccess = {
        enabled: r.enabled,
        allowTitles: r.allowTitles,
        ...NO_MCP_CAPABILITIES,
    };
    for (const name of MCP_CAPABILITIES) {
        const value = r[name];
        if (value === undefined) continue;
        if (typeof value !== 'boolean') throw new TypeError('Недопустимые разрешения MCP');
        access[name] = value;
    }
    return access;
}
