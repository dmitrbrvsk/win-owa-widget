// Wires NewCalendarTools to the running calendars and native confirmations.
import { meetingCancelText, meetingConfirmText } from '../../shared/meetingConfirm';
import { type CalendarEvent, type RsvpAction } from '../../shared/types';
import { parseCreateMeeting } from '../../shared/validate';
import { type CalendarAccounts } from '../calendarAccounts';
import { type CalendarService } from '../calendarService';

import { type McpEventTarget, type NewToolDeps, NewCalendarTools } from './calendarTools';
import { projectEvent } from './catalogProjection';

interface FactoryOptions {
    service: CalendarService;
    accounts?: CalendarAccounts;
    confirm(options: Electron.MessageBoxOptions): Promise<boolean>;
    english(): boolean;
}

interface Resolved {
    calendar: CalendarService;
    rawId: string;
}

export function createCalendarToolbox(options: FactoryOptions): NewCalendarTools {
    const { service, accounts, confirm } = options;

    /** The calendar a tool acts for: the chosen account when allowed, otherwise the only one. */
    const calendarFor = (accountId?: string): CalendarService | undefined => {
        if (!accounts) return service;
        if (accountId && accounts.has(accountId)) return accounts.calendar(accountId);
        const primary = accounts.primaryId;
        return primary ? accounts.calendar(primary) : undefined;
    };

    const resolve = (event: CalendarEvent): Resolved | undefined => {
        if (accounts) {
            try {
                const target = accounts.target(event.id);
                return { calendar: target.calendar, rawId: target.id };
            } catch {
                return undefined;
            }
        }
        return { calendar: service, rawId: event.id };
    };

    const deps: NewToolDeps = {
        ownEmail: (accountId) => calendarFor(accountId)?.ownAddress() ?? Promise.resolve(undefined),
        now: () => new Date(),
        findEvent(handle, ctx) {
            const raw = ctx.ids.rawIdOf(handle);
            if (!raw) return undefined;
            const event = ctx.view.events.find((item) => item.id === raw);
            if (!event) return undefined;
            const target = resolve(event);
            if (!target) return undefined;
            const out: McpEventTarget = {
                event,
                accountId: event.accountId,
                localId: target.rawId,
            };
            return out;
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
        resolvePeople: (query, accountId) =>
            calendarFor(accountId)?.resolvePeople(query) ?? Promise.resolve([]),
        org: (email, accountId) =>
            calendarFor(accountId)?.organizationHierarchy(email) ?? Promise.resolve(undefined),
        profile: (email, accountId) =>
            calendarFor(accountId)?.personProfile(email) ?? Promise.resolve(undefined),
        availability: (req, accountId) =>
            calendarFor(accountId)?.availability(req) ??
            Promise.resolve({ start: req.start, end: req.end, slotMinutes: 30, people: [] }),
        async createMeeting(input, accountId) {
            const calendar = calendarFor(accountId);
            if (!calendar) throw new Error('Аккаунт не настроен');
            const validated = parseCreateMeeting(input, new Date());
            const text = meetingConfirmText(validated, options.english() ? 'en' : 'ru');
            const approved = await confirm({
                type: 'question',
                title: 'OWA Widget',
                message: text.message,
                detail: text.detail,
                buttons: text.buttons,
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            });
            if (!approved) return { status: 'cancelled' };
            await calendar.createMeeting(validated);
            return { status: 'created' };
        },
        async cancelMeeting(target) {
            const resolved = resolve(target.event);
            if (!resolved) throw new Error('Встреча не найдена');
            const before = await resolved.calendar.meetingBefore(resolved.rawId);
            const count = before.requiredAttendees.length + before.optionalAttendees.length;
            const text = meetingCancelText(before, count, options.english() ? 'en' : 'ru');
            const approved = await confirm({
                type: 'warning',
                title: 'OWA Widget',
                message: text.message,
                detail: text.detail,
                buttons: text.buttons,
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            });
            if (!approved) return { status: 'cancelled' };
            await resolved.calendar.cancelMeeting(before);
            return { status: 'cancelledMeeting' };
        },
        async respond(target, action: RsvpAction, message?: string) {
            const resolved = resolve(target.event);
            if (!resolved) throw new Error('Встреча не найдена');
            const event = resolved.calendar.replyTarget(resolved.rawId);
            const text = respondText(event, action, options.english());
            const approved = await confirm({
                type: 'question',
                title: 'OWA Widget',
                message: text.message,
                detail: text.detail,
                buttons: text.buttons,
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            });
            if (!approved) throw new Error('Пользователь отменил ответ');
            await resolved.calendar.respond(resolved.rawId, action, message);
        },
    };
    return new NewCalendarTools(deps);
}

function respondText(
    event: CalendarEvent,
    action: RsvpAction,
    english: boolean,
): { message: string; detail: string; buttons: [string, string] } {
    const answer =
        action === 'accept'
            ? english
                ? 'Accept'
                : 'Принять'
            : action === 'tentative'
              ? english
                ? 'Tentative'
                : 'Под вопросом'
              : english
                ? 'Decline'
                : 'Отклонить';
    return {
        message: english
            ? `Answer the invitation: ${answer.toLowerCase()}?`
            : `Ответить на приглашение: «${answer.toLowerCase()}»?`,
        detail: english
            ? `Meeting: ${event.title}\nThe organizer gets your answer by email.`
            : `Встреча: ${event.title}\nОрганизатор получит ваш ответ по почте.`,
        buttons: english ? ['Cancel', answer] : ['Отмена', answer],
    };
}

