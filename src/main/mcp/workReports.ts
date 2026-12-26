import { weekStart } from '../../shared/availability';
import { addDays, isEffectivelyCancelled, startOfDay } from '../../shared/events';
import { parseBound } from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { oneLine } from '../../shared/text';
import { type CalendarEvent } from '../../shared/types';
import { parseStatsRequest } from '../../shared/validate';

import { readAccount } from './mailAccounts';
import { conversationJson } from './mailFormat';
import { type MailHandles } from './mailHandles';
import { type MailToolDeps } from './mailToolTypes';
import { type ToolContext } from './toolbox';
import { checkCalendarPrivacy, requireCapability } from './toolCommon';
import { type WorkdayMail } from './toolsMailWorkday';

interface Interval {
    from: number;
    to: number;
}
const DAY = 86_400_000;
function checkPeriod({ from, to }: Interval) {
    if (
        to <= from ||
        to - from > 31 * DAY + 3_600_000 ||
        from < Date.now() - 732 * DAY ||
        from > Date.now()
    )
        throw new McpToolError(
            'invalid_argument',
            'Select a past period of 1–31 calendar days within the last two years.',
        );
}
function tags(topic: string, preview: string) {
    const text = `${topic} ${preview}`;
    return [
        /согласова[нл]|утвержд|решили|принято решение|approved|agreed|decided/iu.test(text)
            ? 'decision'
            : null,
        /блокир|зависит от|задержк|blocker|blocked|delayed/iu.test(text) ? 'blocker' : null,
        /\?|прошу|пожалуйста|необходимо|please|could you/iu.test(text) ? 'request' : null,
    ].filter((tag) => tag !== null);
}

export class WorkReports {
    constructor(
        private readonly deps: MailToolDeps,
        private readonly handles: MailHandles,
    ) {}

    private async mail(
        range: Interval,
        account: string | undefined,
        ctx: ToolContext,
        folder: 'inbox' | 'sentitems',
    ) {
        ctx.assertActive();
        const { page, sessionId } = await this.deps.search(
            {
                text: '',
                from: [],
                folder,
                receivedFrom: new Date(range.from).toISOString(),
                receivedTo: new Date(range.to).toISOString(),
            },
            0,
            50,
            account,
        );
        try {
            ctx.assertActive();
            const rows = page.conversations
                .filter((row) => {
                    const time = Date.parse(row.lastDelivery ?? '');
                    return !row.isProtected && time >= range.from && time < range.to;
                })
                .map((row) => {
                    const item = conversationJson(row, this.handles, account, {
                        id: folder,
                        system: folder,
                        fromSearch: true,
                    });
                    const signals = tags(item.subject, item.preview);
                    const priority =
                        Number(row.isFlagged) * 5 +
                        Number(row.importance.toLowerCase() === 'high') * 4 +
                        Number(signals.includes('blocker')) * 3 +
                        Number(signals.includes('request')) * 2 +
                        Number(row.unreadCount > 0) -
                        Number(item.from_system) * 2;
                    return { ...item, signals, priority };
                })
                .toSorted((a, b) => b.priority - a.priority);
            return {
                items: rows.slice(0, 20),
                partial: page.moreAvailable || page.rowCount > rows.length || rows.length > 20,
            };
        } finally {
            if (page.moreAvailable && page.rowCount > 0)
                await this.deps.endSearch(sessionId, account).catch(() => {});
            ctx.assertActive();
        }
    }

    private async calendar(range: Interval, id: string | undefined, ctx: ToolContext) {
        const loaded = ctx.view.events.filter((e) => !id || e.accountId === id);
        const history = ctx.accessFor(id).allowHistory && this.deps.history;
        const events = history
            ? await history(
                  parseStatsRequest({
                      start: new Date(range.from).toISOString(),
                      end: new Date(range.to).toISOString(),
                  }),
                  id,
              )
            : loaded;
        ctx.assertActive();
        if (history) requireCapability(ctx, 'allowHistory', 'Calendar history disabled.', id);
        const visible =
            ctx.accessFor(id).allowTitles &&
            (!id || !ctx.view.titleAccounts || ctx.view.titleAccounts.has(id));
        const project = (e: CalendarEvent) => ({
            start: e.start,
            end: e.end,
            title: visible ? oneLine(e.title, 200) : undefined,
            organizer: e.isOrganizer,
            response: e.responseType,
            cancelled: isEffectivelyCancelled(e),
        });
        const selected = events
            .filter((e) => Date.parse(e.start) < range.to && Date.parse(e.end) > range.from)
            .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
        const upcoming = loaded
            .filter(
                (e) =>
                    Date.parse(e.start) >= range.to &&
                    !isEffectivelyCancelled(e) &&
                    e.responseType !== 'declined',
            )
            .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
        return {
            planned_minutes: selected
                .filter(
                    (e) =>
                        !e.isAllDay &&
                        !isEffectivelyCancelled(e) &&
                        e.responseType !== 'declined' &&
                        e.showAs !== 'free',
                )
                .reduce(
                    (total, e) =>
                        total +
                        (Math.min(range.to, Date.parse(e.end)) -
                            Math.max(range.from, Date.parse(e.start))) /
                            60_000,
                    0,
                ),
            source: history ? 'exchange' : 'loaded',
            partial: !history || selected.length > 50,
            total: selected.length,
            meetings: selected.slice(0, 50).map(project),
            upcoming: upcoming.slice(0, 10).map(project),
        };
    }

    async weekly(args: Record<string, unknown>, ctx: ToolContext, workday: WorkdayMail) {
        const data = workflowInput('get_weekly_review', args);
        const monday = weekStart(
            data.week_of ? new Date(parseBound(data.week_of, 'week_of')) : new Date(),
        );
        const from = monday.getTime();
        const to = addDays(monday, 7).getTime();
        const range = { from, to };
        checkPeriod(range);
        checkCalendarPrivacy(ctx.view);
        const id = readAccount(args, ctx);
        const calendar = await this.calendar(range, id, ctx);
        const mailPeriod = { from, to: Math.min(to, Date.now() + 1) };
        const inbox = await this.mail(mailPeriod, id, ctx, 'inbox');
        const sent = await this.mail(mailPeriod, id, ctx, 'sentitems');
        const start = monday.toISOString();
        const end = new Date(to).toISOString();
        const commitments = await workday.commitments(
            { account_id: id, from: start, to: new Date(mailPeriod.to).toISOString() },
            ctx,
        );
        ctx.assertActive();
        requireCapability(ctx, 'allowMailRead', 'Mail access changed.', id);
        const evidence = [...inbox.items, ...sent.items];
        const references = (tag: string) =>
            evidence.filter((row) => row.signals.includes(tag)).map((row) => row.thread_id);
        return {
            start,
            end,
            calendar,
            inbox,
            sent,
            commitments,
            possible_decisions: references('decision'),
            possible_blockers: references('blocker'),
            next_week: calendar.upcoming.filter(
                (e) => Date.parse(e.start) < addDays(monday, 14).getTime(),
            ),
            partial:
                calendar.partial || inbox.partial || sent.partial || commitments.partial === true,
            warning:
                'Summarize only evidenced results. Check the original threads. Scheduled time is not proof of attendance or completion.',
        };
    }

    async catchUp(args: Record<string, unknown>, ctx: ToolContext) {
        const data = workflowInput('catch_up', args);
        const now = new Date();
        const to = data.to
            ? Math.min(parseBound(data.to, 'to', true), now.getTime() + 1)
            : now.getTime() + 1;
        const from = data.from
            ? parseBound(data.from, 'from')
            : addDays(startOfDay(new Date(to - 1)), -13).getTime();
        const range = { from, to };
        checkPeriod(range);
        checkCalendarPrivacy(ctx.view);
        const id = readAccount(args, ctx);
        const calendar = await this.calendar(range, id, ctx);
        const inbox = await this.mail(range, id, ctx, 'inbox');
        requireCapability(ctx, 'allowMailRead', 'Mail access changed.', id);
        return {
            start: new Date(from).toISOString(),
            end: new Date(to).toISOString(),
            calendar,
            inbox,
            priorities: inbox.items
                .filter((row) => row.priority > 0)
                .slice(0, 5)
                .map((row) => row.thread_id),
            pending_invitations: calendar.upcoming.filter((e) => e.response === 'notResponded'),
            partial: calendar.partial || inbox.partial,
            warning:
                'Signals are candidates from mail previews. Verify decisions in the source threads. Calendar shows scheduled events, not attendance or a complete change log.',
        };
    }
}
