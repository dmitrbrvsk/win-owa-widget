export const MCP_ERROR_CODES = [
    'setting_disabled',
    'cancelled',
    'send_rejected',
    'invalid_argument',
    'not_found',
    'not_supported',
    'past_event',
    'unavailable',
] as const;

export type McpErrorCode = (typeof MCP_ERROR_CODES)[number];

export interface McpToolFailure {
    code: McpErrorCode;
    message: string;
}

export function isMcpErrorCode(value: unknown): value is McpErrorCode {
    return typeof value === 'string' && (MCP_ERROR_CODES as readonly string[]).includes(value);
}

/** A tool-level failure whose safe message and machine code may reach an MCP client. */
export class McpToolError extends Error {
    constructor(
        readonly code: McpErrorCode,
        message: string,
    ) {
        super(message);
        this.name = 'McpToolError';
    }
}

/** Bridge payload that carries a tool error instead of data. */
export function toolErrorPayload(error: McpToolError): Record<string, unknown> {
    return { toolError: { code: error.code, message: error.message } };
}

export function toolErrorOf(payload: unknown): McpToolFailure | undefined {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
    const raw = (payload as Record<string, unknown>).toolError;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const entry = raw as Record<string, unknown>;
    if (
        !isMcpErrorCode(entry.code) ||
        typeof entry.message !== 'string' ||
        entry.message.length > 300
    )
        return undefined;
    return { code: entry.code, message: entry.message };
}
