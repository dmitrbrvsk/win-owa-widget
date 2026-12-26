import { htmlToText } from '../../shared/htmlText';
import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { oneLine } from '../../shared/text';
import {
    type MailConversation,
    type MailConversationPage,
    type MailMessage,
} from '../owa/mailTypes';

import { sentAt } from './mailCommitments';
import { listProgress } from './mailFilters';
import { threadHandle } from './mailFormat';
import { type MailHandles } from './mailHandles';
import { messageHandle } from './mailMessages';

const SENT = { id: 'sentitems', system: 'sentitems' };

interface Identity {
    owner?: string;
    sentFolder?: string;
}

function outgoing(row: MailConversation, last: MailMessage, { owner, sentFolder }: Identity) {
    if (owner && last.from?.email && last.from.email.toLowerCase() !== owner.toLowerCase())
        return false;
    if (row.itemRefs.length) return row.itemRefs.some((ref) => ref.id === last.ref.id);
    return !!sentFolder && last.parentFolderId === sentFolder;
}

export function unansweredWindow(
    args: Record<string, unknown>,
    handles: MailHandles,
    account?: string,
) {
    const input = workflowInput('find_unanswered_requests', args);
    const cursor = input.cursor ? handles.get(account, 'unanswered', input.cursor) : undefined;
    if (cursor && (input.days !== undefined || input.min_age_hours !== undefined))
        throw new McpToolError('invalid_argument', 'Continue with cursor only.');
    const now = Date.now();
    const from = cursor?.from ?? now - (input.days ?? 14) * 86_400_000;
    const to = cursor?.to ?? now - (input.min_age_hours ?? 24) * 3_600_000;
    if (from > to) throw new McpToolError('invalid_argument', 'Minimum age exceeds search period.');
    return { handles, account, cursor, from, to, now };
}

type Search = ReturnType<typeof unansweredWindow>;
interface Scan {
    threads: Array<{ row: MailConversation; messages: MailMessage[] }>;
    identity: Identity;
    checked: number;
    partial: boolean;
}

function unansweredCandidates(
    { threads, identity }: Scan,
    { handles, account, from, to, now }: Search,
) {
    const owner = identity.owner?.toLowerCase();
    const candidates = [];
    let skipped = false;
    for (const { row, messages } of threads) {
        const last = messages[0];
        const sent = sentAt(last);
        if (sent < from || sent > to) continue;
        if (!outgoing(row, last, identity)) continue;
        if (messages.some((m) => m !== last && sentAt(m) === sent) || last.hiddenRecipientCount) {
            skipped = true;
            continue;
        }
        const recipients = [...last.to, ...last.cc].filter(
            (r) => r.email && r.email.toLowerCase() !== owner,
        );
        if (!recipients.length) continue;
        candidates.push({
            message_id: handles.put(account, 'message', messageHandle(last)),
            subject: oneLine(last.subject, 200),
            sent: last.sent ?? last.received,
            excerpt: oneLine(htmlToText(last.bodyHtml ?? '') || last.preview, 400),
            thread_id: threadHandle(row, handles, account, SENT),
            recipients: recipients.slice(0, 20).map((p) => oneLine(p.email ?? '', 254)),
            age_days: Math.floor((now - sent) / 86_400_000),
            sender_verified: !!owner && !!last.from?.email,
        });
    }

    return { candidates, skipped };
}

export function unansweredPage(page: MailConversationPage, search: Search, scan: Scan) {
    const { handles, account, cursor, from, to } = search;
    const { checked, partial } = scan;
    const { candidates, skipped } = unansweredCandidates(scan, search);
    const progress = listProgress(page, cursor?.position ?? 0, cursor?.key);
    const next = progress.continuation
        ? handles.put(account, 'unanswered', {
              key: progress.continuation,
              position: progress.position,
              from,
              to,
          })
        : undefined;
    return {
        candidates,
        checked,
        next_cursor: next,
        partial:
            partial ||
            skipped ||
            progress.more ||
            (page.rowCount !== undefined && page.rowCount > page.conversations.length),
        warning:
            'Candidates only. Verify a response was requested. Moved, omitted or separate replies may be missing.',
    };
}
