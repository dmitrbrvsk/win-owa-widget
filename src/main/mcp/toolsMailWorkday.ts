import { inviteFromMail } from './inviteFromMail';
import { workflowInput } from '../../shared/mcpWorkflows';
import { isEffectivelyCancelled } from '../../shared/events';
import { htmlToText } from '../../shared/htmlText';
import {
    checkKeys,
    optionalInt,
    optionalString,
    type ParsedPeriod,
    periodRange,
} from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import { oneLine } from '../../shared/text';
import { OwaError } from '../owa/errors';
import { type MailConversation, type MailMessage } from '../owa/mailTypes';

import { mailMetadata, READ_DENIED, readAccount } from './mailAccounts';
import { commitment, sentAt, thisWeek } from './mailCommitments';
import { listProgress } from './mailFilters';
import { threadHandle } from './mailFormat';
import { ALL_FOLDERS, type MailHandles } from './mailHandles';
import { messageHandle } from './mailMessages';
import { type MailToolDeps } from './mailToolTypes';
import { type ToolContext } from './toolbox';
import { displayedTitle, loadedEvent, requireCapability } from './toolCommon';

type Args = Record<string, unknown>;
const THREAD_LIMIT = 12;
const CANDIDATE_LIMIT = 25;
const SENT = { id: 'sentitems', system: 'sentitems' };

function target(args: Args, ctx: ToolContext) {
    const id = optionalString(args, 'event_id', 200) ?? '';
    const event = loadedEvent(ctx, id);
    if (!event || isEffectivelyCancelled(event))
        throw new McpToolError('not_found', 'Meeting unavailable.');
    requireCapability(ctx, 'allowTitles', 'Meeting titles are disabled.', event.accountId);
    const title = displayedTitle(event, ctx);
    if (title === undefined) throw new McpToolError('unavailable', 'Meeting title unavailable.');
    requireCapability(ctx, 'allowMailRead', READ_DENIED, event.accountId);
    return { eventId: id, title, account: event.accountId };
}

// Never interpret a meeting title as Exchange query syntax.
function literalQuery(input: string) {
    const words = input.replace(/^(?:(?:re|fw|fwd):\s*)+/i, '').match(/[\p{L}\p{N}]{2,40}|\d/gu);
    if (!words) throw new McpToolError('invalid_argument', 'Provide topic keywords.');
    return words
        .slice(0, 6)
        .map((word) => `"${word}"`)
        .join(' ');
}

export class WorkdayMail {
    constructor(
        private readonly deps: MailToolDeps,
        private readonly handles: MailHandles,
    ) {}

    private async read(
        conversations: MailConversation[],
        ctx: ToolContext,
        account?: string,
        since = -Infinity,
        until = Date.now(),
    ) {
        const threads = [];
        let partial = false;
        for (const row of conversations) {
            ctx.assertActive();
            if (row.isProtected) {
                partial = true;
                continue;
            }
            // eslint-disable-next-line no-await-in-loop -- Keep mailbox requests sequential.
            const thread = await this.deps
                .thread(row.id, THREAD_LIMIT, account, false)
                .catch((error: unknown) => {
                    if (error instanceof OwaError || error instanceof McpToolError) throw error;
                });
            ctx.assertActive();
            if (!thread) {
                partial = true;
                continue;
            }
            const messages = thread.messages
                .filter(
                    (m) => !m.isDraft && !m.isProtected && sentAt(m) >= since && sentAt(m) <= until,
                )
                .toSorted((a, b) => sentAt(b) - sentAt(a))
                .slice(0, THREAD_LIMIT);
            if (
                thread.incomplete ||
                messages.length < thread.totalMessageCount ||
                messages.length < thread.messages.length ||
                messages.some((m) => m.bodyTruncated || !m.bodyHtml)
            )
                partial = true;
            if (messages.length) threads.push({ row, messages });
            else partial = true;
        }
        return { threads, partial };
    }

    private source(m: MailMessage, excerpt: string, account?: string) {
        return {
            message_id: this.handles.put(account, 'message', messageHandle(m)),
            subject: oneLine(m.subject, 200),
            sent: m.sent ?? m.received,
            excerpt,
        };
    }

    async prepare(args: Args, ctx: ToolContext) {
        checkKeys(args, ['event_id', 'query', 'limit']);
        const { eventId, title, account } = target(args, ctx);
        const text = literalQuery(optionalString(args, 'query', 100) ?? title);
        const limit = optionalInt(args, 'limit', 1, 5) ?? 3;
        const now = Date.now();
        const since = now - 30 * 86_400_000;
        const receivedFrom = new Date(since).toISOString();
        ctx.assertActive();
        const { page, sessionId } = await this.deps.search(
            {
                text,
                folder: ALL_FOLDERS.id,
                from: [],
                receivedFrom,
                receivedTo: new Date(now + 1).toISOString(),
            },
            0,
            limit,
            account,
        );
        try {
            ctx.assertActive();
            const { threads, partial } = await this.read(
                page.conversations.slice(0, limit),
                ctx,
                account,
                since,
                now,
            );
            return {
                ...mailMetadata(ctx, account),
                event_id: eventId,
                title,
                query: text,
                since: receivedFrom,
                partial:
                    partial ||
                    page.moreAvailable ||
                    page.rowCount > threads.length ||
                    threads.some((t) => t.messages.length > 3),
                threads: threads.map(({ row, messages }) => ({
                    thread_id: threadHandle(row, this.handles, account, {
                        ...ALL_FOLDERS,
                        fromSearch: true,
                    }),
                    messages: messages.slice(0, 3).map((m) => ({
                        ...this.source(
                            m,
                            oneLine(htmlToText(m.bodyHtml ?? '') || m.preview, 500),
                            account,
                        ),
                        from: oneLine(m.from?.email ?? m.from?.name ?? '', 254),
                    })),
                })),
            };
        } finally {
            // The mail client already closes searches without a continuation.
            if (page.moreAvailable && page.rowCount > 0)
                await this.deps.endSearch(sessionId, account).catch(() => {});
            ctx.assertActive();
        }
    }

    // Exchange can omit folder-local ItemIds. In that case verify ParentFolderId.
    private async identity(rows: MailConversation[], ctx: ToolContext, account?: string) {
        const owner = rows.length ? await this.deps.ownEmail?.(account) : undefined;
        ctx.assertActive();
        if (rows.every((c) => c.itemRefs.length)) return { owner };
        const folders = await this.deps.folders(account);
        return { owner, sentFolder: folders.find((f) => f.distinguishedId === SENT.id)?.id };
    }

    invite(args: Args, ctx: ToolContext) {
        return inviteFromMail(args, ctx, this.deps, this.handles);
    }

    async unanswered(args: Args, ctx: ToolContext) {
        const input = workflowInput('find_unanswered_requests', args);
        const account = readAccount(args, ctx);
        const cursor = input.cursor
            ? this.handles.get(account, 'unanswered', input.cursor)
            : undefined;
        if (cursor && (input.days !== undefined || input.min_age_hours !== undefined))
            throw new McpToolError('invalid_argument', 'Continue with cursor only.');
        const now = Date.now();
        const from = cursor?.from ?? now - (input.days ?? 14) * 86400000;
        const to = cursor?.to ?? now - (input.min_age_hours ?? 24) * 3600000;
        if (from > to)
            throw new McpToolError('invalid_argument', 'Minimum age exceeds search period.');
        const page = await this.deps.conversations('sentitems', cursor?.key, false, 8, account);
        ctx.assertActive();
        const rows = page.conversations.filter(
            (r) => !r.lastDelivery || Date.parse(r.lastDelivery) >= from,
        );
        const { threads, partial } = await this.read(rows, ctx, account);
        const owner = (await this.deps.ownEmail?.(account))?.toLowerCase();
        ctx.assertActive();
        const candidates = [];
        let skipped = 0;
        for (const { row, messages } of threads) {
            const last = messages[0];
            const sent = sentAt(last);
            if (sent < from || sent > to) continue;
            if (
                !row.itemRefs.some((ref) => ref.id === last.ref.id) ||
                (owner && last.from?.email && last.from.email.toLowerCase() !== owner)
            )
                continue;
            if (
                messages.some((m) => m !== last && sentAt(m) === sent) ||
                last.hiddenRecipientCount
            ) {
                skipped++;
                continue;
            }
            const recipients = [...last.to, ...last.cc].filter(
                (r) => r.email && r.email.toLowerCase() !== owner,
            );
            if (!recipients.length) continue;
            candidates.push({
                ...this.source(
                    last,
                    oneLine(htmlToText(last.bodyHtml ?? '') || last.preview, 400),
                    account,
                ),
                thread_id: threadHandle(row, this.handles, account, SENT),
                recipients: recipients.slice(0, 20).map((p) => oneLine(p.email ?? '', 254)),
                age_days: Math.floor((now - sent) / 86400000),
                sender_verified: !!owner && !!last.from?.email,
            });
        }
        const progress = listProgress(page, cursor?.position ?? 0, cursor?.key);
        const next = progress.continuation
            ? this.handles.put(account, 'unanswered', {
                  key: progress.continuation,
                  position: progress.position,
                  from,
                  to,
              })
            : undefined;
        return {
            candidates,
            checked: rows.length,
            next_cursor: next,
            partial:
                partial ||
                progress.more ||
                skipped > 0 ||
                (page.rowCount !== undefined && page.rowCount > page.conversations.length),
            warning:
                'Candidates only. Verify a response was requested. Moved, omitted or separate replies may be missing.',
        };
    }

    async commitments(args: Args, ctx: ToolContext) {
        checkKeys(args, ['account_id', 'cursor', 'from', 'to']);
        const account = readAccount(args, ctx);
        const cursor = optionalString(args, 'cursor', 200);
        if (cursor !== undefined) checkKeys(args, ['account_id', 'cursor']);
        const previous =
            cursor === undefined ? undefined : this.handles.get(account, 'commitments', cursor);
        if (previous && 'page' in previous) return previous.page;
        const range = previous?.range ?? periodRange(args, thisWeek());
        ctx.assertActive();
        const page = await this.deps.conversations(SENT.id, previous?.key, false, 10, account);
        ctx.assertActive();
        const { position, more, continuation } = listProgress(
            page,
            previous?.position ?? 0,
            previous?.key,
        );
        const rows = page.conversations.filter(
            (c) => !(Date.parse(c.lastDelivery ?? '') < range.from),
        );
        const identity = await this.identity(rows, ctx, account);
        ctx.assertActive();
        const { threads, partial } = await this.read(rows, ctx, account);
        const { candidates, incomplete } = this.extract(threads, range, identity, account);
        const skipped = (page.rowCount ?? 0) > page.conversations.length;
        let next = continuation
            ? this.handles.put(account, 'commitments', { key: continuation, range, position })
            : undefined;
        const missing = partial || incomplete || skipped || (more && !continuation);
        const result = (start: number) => ({
            start: range.start,
            end: range.end,
            checked: start ? 0 : rows.length,
            candidates: candidates.slice(start, start + CANDIDATE_LIMIT),
            partial: missing || !!next,
            next_cursor: next,
            warning: 'Possible promises. Deadlines and completion unverified.',
        });
        // Link overflow pages to the Exchange continuation in reverse order.
        for (
            let i = Math.floor((candidates.length - 1) / CANDIDATE_LIMIT) * CANDIDATE_LIMIT;
            i > 0;
            i -= CANDIDATE_LIMIT
        ) {
            next = this.handles.put(account, 'commitments', { page: result(i) });
        }
        return result(0);
    }

    private extract(
        threads: Array<{ row: MailConversation; messages: MailMessage[] }>,
        range: ParsedPeriod,
        { owner, sentFolder }: { owner?: string; sentFolder?: string },
        account?: string,
    ) {
        const candidates = [];
        let incomplete = false;
        for (const { row, messages } of threads) {
            const ids = new Set(row.itemRefs.map((ref) => ref.id));
            const sent = messages.filter((m) => {
                if (owner && m.from?.email && m.from.email.toLowerCase() !== owner.toLowerCase())
                    return false;
                return ids.size ? ids.has(m.ref.id) : sentFolder && m.parentFolderId === sentFolder;
            });
            if (!sent.length || row.invalidItemRefs || sent.length < ids.size) incomplete = true;
            for (const m of sent) {
                const time = sentAt(m);
                if (!(time >= range.from) || !(time < range.to)) continue;
                const excerpt = commitment(m);
                if (!excerpt) continue;
                candidates.push({
                    ...this.source(m, excerpt, account),
                    thread_id: threadHandle(row, this.handles, account, SENT),
                    to: m.to.slice(0, 5).map((a) => oneLine(a.email ?? a.name, 254)),
                    cc: m.cc.slice(0, 5).map((a) => oneLine(a.email ?? a.name, 254)),
                    sender_verified: !!owner && !!m.from?.email,
                    more_recipients:
                        m.to.length > 5 || m.cc.length > 5 || m.hiddenRecipientCount > 0,
                    later_sent: sent.some((other) => sentAt(other) > time),
                });
            }
        }
        return { candidates, incomplete };
    }
}
