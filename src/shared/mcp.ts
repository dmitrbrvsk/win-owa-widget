export const MCP_CAPABILITIES = [
    'allowTitles',
    'allowDetails',
    'allowPeople',
    'allowAvailability',
    'allowCreate',
    'allowCancel',
    'allowRespond',
] as const;
export type McpCapability = (typeof MCP_CAPABILITIES)[number];

export interface McpAccess {
    enabled: boolean;
    allowTitles: boolean;
    /** Attendees, descriptions, locations and join links of meetings. */
    allowDetails?: boolean;
    /** Address book lookups and profiles of people. */
    allowPeople?: boolean;
    /** Free/busy of other people through Exchange. */
    allowAvailability?: boolean;
    /** Creating meetings and sending invitations. */
    allowCreate?: boolean;
    /** Cancelling meetings the user organizes. */
    allowCancel?: boolean;
    /** Answering invitations. */
    allowRespond?: boolean;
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
] as const;
export type McpToolName = (typeof MCP_TOOL_NAMES)[number];

export type McpOptionalCapability = Exclude<McpCapability, 'allowTitles'>;

export const NO_MCP_CAPABILITIES: Record<McpOptionalCapability, boolean> = {
    allowDetails: false,
    allowPeople: false,
    allowAvailability: false,
    allowCreate: false,
    allowCancel: false,
    allowRespond: false,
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

/** Capabilities that become available with `next` and were not with `previous`. */
export function widenedCapabilities(previous: McpAccess, next: McpAccess): McpCapability[] {
    return MCP_CAPABILITIES.filter((name) => next[name] && !previous[name]);
}
