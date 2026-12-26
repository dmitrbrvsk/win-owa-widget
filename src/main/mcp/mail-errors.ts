// Mail failures in words an MCP client can act on. Never forwards the server's own text.
import { type McpErrorCode, McpToolError } from '../../shared/mcp-errors';
import { isUnsent, OwaError } from '../owa/errors';
import { deliveryUncertain } from '../owa/ews-responses';
import { MailNotFound } from '../owa/mail-client';
import { OwaResponseLimitError } from '../owa/response-limit';

function describe(error: unknown): [McpErrorCode, string] | undefined {
    if (error instanceof McpToolError) return [error.code, error.message];
    if (error instanceof MailNotFound)
        return [
            'not_found',
            'Not found in the mailbox; it may have been moved or deleted. List the mail again.',
        ];
    if (error instanceof OwaResponseLimitError)
        return ['unavailable', 'Exchange returned too much data. Request fewer items at once.'];
    if (!(error instanceof OwaError))
        // The request never started: no signed-in account, or the account changed meanwhile.
        return isUnsent(error)
            ? ['unavailable', 'The mail account is not available. Check it in OWA Widget settings.']
            : undefined;
    if (error.retryAt !== undefined) {
        const seconds = Math.max(1, Math.ceil((error.retryAt - Date.now()) / 1000));
        return ['unavailable', `Too many mail requests. Retry after ${seconds} seconds.`];
    }
    if (error.status === 429 || error.status === 503)
        return ['unavailable', 'Exchange is busy. Try again later.'];
    switch (error.kind) {
        case 'auth':
            return ['unavailable', 'Exchange sign-in failed. Check the account in OWA Widget.'];
        case 'network':
            return ['unavailable', 'No connection to Exchange. Try again later.'];
        case 'certificate':
            return ['unavailable', 'The Exchange certificate is not trusted. Check OWA Widget.'];
        default:
            return ['unavailable', 'Exchange could not complete the mail request.'];
    }
}

/** Known failures become a typed refusal; anything else stays hidden from the client. */
export function mailToolError(error: unknown, prefix = ''): unknown {
    const known = describe(error);
    return known ? new McpToolError(known[0], prefix + known[1]) : error;
}

/** True only when Exchange certainly did not act on the request, so repeating it is safe. */
export function notSubmitted(error: unknown): boolean {
    if (isUnsent(error) || error instanceof McpToolError) return true;
    if (!(error instanceof OwaError)) return false;
    return (
        error.kind === 'auth' ||
        error.kind === 'certificate' ||
        (error.kind === 'network' && !deliveryUncertain(error))
    );
}
