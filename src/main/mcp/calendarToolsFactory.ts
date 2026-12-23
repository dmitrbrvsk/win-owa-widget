// Wires NewCalendarTools to the running calendars and native confirmations.
import { displayTitle } from '../../shared/events';
import { McpToolError } from '../../shared/mcpErrors';
import { oneLine } from '../../shared/text';
import { type CalendarEvent, type RsvpAction } from '../../shared/types';
import { parseCreateMeeting } from '../../shared/validate';
import { type CalendarAccounts } from '../calendarAccounts';
import { type CalendarService } from '../calendarService';
import { GateRefused } from '../gateRefused';
import { RequestGate } from '../limits';
import { type MeetingGate, type Operation, SlidingWindow } from '../meetingGate';

import { accountIdentity } from './accountIdentity';
import { answerDialogs, cancelDialogs, createDialogs, replyComment } from './calendarConfirm';
import { NewCalendarTools, type NewToolDeps } from './calendarTools';
import { projectEvent } from './catalogProjection';
import { loadedEvent } from './toolCommon';
import { type ActiveCheck } from './toolTypes';

interface FactoryOptions {
    service: CalendarService;
    accounts?: CalendarAccounts;
    confirm: (options: Electron.MessageBoxOptions) => Promise<boolean>;
    english: () => boolean;
    /** The gate of the windows: one send at a time, shared hourly and dialog limits. */
    gate: MeetingGate;
}

interface Resolved {
    calendar: CalendarService;
    rawId: string;
}

/** Answers without words are not mail to a list, but their dialogs are capped all the same. */
const MAX_ANSWER_PROMPTS = 30;
const TEN_MIN_MS = 10 * 60_000;

/** A refusal of the shared gate, as a coded tool error. Its own text is for the windows. */
function gateError(error: unknown): unknown {
    return error instanceof GateRefused
        ? new McpToolError(
              'unavailable',
              'Another confirmation is open or a sending limit is reached. Nothing was sent; try again later.',
          )
        : error;
}

export function createCalendarToolbox(options: FactoryOptions): NewCalendarTools {
    const { service, accounts, confirm, gate } = options;
    const answerPrompts = new SlidingWindow(MAX_ANSWER_PROMPTS, TEN_MIN_MS);
    const lang = () => (options.english() ? 'en' : 'ru');
    // The MCP path shares the address-book cap with the other people tools, not just the bridge budget.
    const peopleGate = new RequestGate(1, 30, 10 * 60_000);

    /** The calendar a tool reads: the chosen account when it is there, otherwise the primary one. */
    const calendarFor = (accountId?: string): CalendarService | undefined => {
        if (!accounts) return service;
        if (accountId && accounts.has(accountId)) return accounts.calendar(accountId);
        const primary = accounts.primaryId;
        return primary ? accounts.calendar(primary) : undefined;
    };

    /** The calendar a tool writes to: an account that has gone is nobody, never the primary one. */
    const writerFor = (accountId?: string) =>
        accounts && accountId && !accounts.has(accountId) ? undefined : calendarFor(accountId);

    const resolve = (event: CalendarEvent): Resolved | undefined => {
        if (accounts) {
            try {
                const target = accounts.target(event.id);
                return { calendar: target.calendar, rawId: target.id };
            } catch {
                return;
            }
        }
        return { calendar: service, rawId: event.id };
    };

    /** Shows every page. The session, or the account behind it, may change while one is open. */
    const review = async (
        dialogs: Electron.MessageBoxOptions[],
        current: () => boolean,
        check?: ActiveCheck,
    ): Promise<boolean> => {
        for (const page of dialogs) {
            // eslint-disable-next-line no-await-in-loop -- The last page approves only after all the others were read.
            if (!(await confirm(page))) return false;
            check?.();
            if (!current())
                throw new McpToolError('unavailable', 'Account changed during confirmation.');
        }
        return true;
    };

    /** The account named in the dialogs, and whether it is still the same one. */
    const actor = (calendar: CalendarService, accountId?: string) => {
        const revision = calendar.accountRevision;
        return {
            name: accounts && accountIdentity(calendar, accounts, accountId),
            current: () =>
                calendar === writerFor(accountId) && calendar.accountRevision === revision,
        };
    };

    const gated = async (prepare: () => Promise<Operation>): Promise<boolean> => {
        try {
            const result = await gate.run(prepare);
            return result.status !== 'cancelled';
        } catch (error) {
            throw gateError(error);
        }
    };

    const deps: NewToolDeps = {
        ownEmail: async (accountId) => calendarFor(accountId)?.ownAddress(),
        now: () => new Date(),
        findEvent(handle, ctx) {
            const event = loadedEvent(ctx, handle);
            if (!event) return;
            const target = resolve(event);
            if (!target) return;
            return { event, accountId: event.accountId, localId: target.rawId };
        },
        project(event, id, ctx, withDetails) {
            const access = ctx.accessFor(event.accountId);
            const titles = access.allowTitles === true && !ctx.view.privacyMode;
            return projectEvent(event, id, titles, withDetails);
        },
        async details(target) {
            const resolved = resolve(target.event);
            if (!resolved) return { attendees: [] };
            return resolved.calendar.details(resolved.rawId);
        },
        resolvePeople: async (query, accountId) => {
            const calendar = calendarFor(accountId);
            if (!calendar) return [];
            let release: () => void;
            try {
                release = peopleGate.enter();
            } catch {
                throw new McpToolError(
                    'unavailable',
                    'Too many address book lookups; try again later.',
                );
            }
            try {
                return await calendar.resolvePeople(query);
            } finally {
                release();
            }
        },
        org: async (email, accountId) => calendarFor(accountId)?.organizationHierarchy(email),
        profile: async (email, accountId) => calendarFor(accountId)?.personProfile(email),
        availability: async (req, accountId) => calendarFor(accountId)?.availability(req),
        async createMeeting(input, accountId, check) {
            const calendar = writerFor(accountId);
            if (!calendar) throw new McpToolError('not_found', 'Account not available.');
            const { name, current } = actor(calendar, accountId);
            const created = await gated(async () => {
                const meeting = parseCreateMeeting(input, new Date());
                const invited = meeting.requiredAttendees.length + meeting.optionalAttendees.length;
                const own = invited ? await calendar.ownAddress() : undefined;
                return {
                    recipients: invited,
                    confirm: () =>
                        review(createDialogs(meeting, lang(), name, own), current, check),
                    deliver: async () => {
                        await calendar.createMeeting(meeting);
                        return { status: 'created', invited };
                    },
                };
            });
            return { created };
        },
        async cancelMeeting(target, check) {
            const resolved = resolve(target.event);
            if (!resolved) throw new Error('Встреча не найдена');
            const { calendar, rawId } = resolved;
            const { name, current } = actor(calendar, target.accountId);
            const removed = await gated(async () => {
                const before = await calendar.meetingBefore(rawId);
                const invited = before.requiredAttendees.length + before.optionalAttendees.length;
                return {
                    recipients: invited,
                    confirm: () => review(cancelDialogs(before, lang(), name), current, check),
                    deliver: async () => {
                        await calendar.cancelMeeting(before);
                        return { status: 'cancelledMeeting', invited };
                    },
                };
            });
            return { removed };
        },
        async respond(target, action: RsvpAction, message?: string, check?: ActiveCheck) {
            const resolved = resolve(target.event);
            if (!resolved) throw new Error('Встреча не найдена');
            const { calendar, rawId } = resolved;
            const { name, current } = actor(calendar, target.accountId);
            const comment = replyComment(message);
            const event = calendar.replyTarget(rawId);
            const hidden = calendar.settings.privacyMode;
            const busy = options.english() ? 'Busy' : 'Занято';
            const title = hidden ? busy : oneLine(displayTitle(event), 120);
            const ask = () =>
                review(
                    answerDialogs({ event, title, action, comment }, lang(), name),
                    current,
                    check,
                );
            if (comment) {
                // An answer with words is mail to another person: the same gate as an invitation.
                const responded = await gated(async () => ({
                    recipients: 1,
                    confirm: ask,
                    deliver: async () => {
                        await calendar.respond(rawId, action, comment);
                        return { status: 'replied', invited: 1 };
                    },
                }));
                return { responded };
            }
            if (!answerPrompts.allows(Date.now()))
                throw new McpToolError('unavailable', 'Too many answers; try again later.');
            answerPrompts.take(Date.now());
            if (!(await ask())) return { responded: false };
            await calendar.respond(rawId, action);
            return { responded: true };
        },
    };
    return new NewCalendarTools(deps);
}
