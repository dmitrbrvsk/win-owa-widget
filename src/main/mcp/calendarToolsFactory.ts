// Wires NewCalendarTools to the running calendars and native confirmations.
import { meetingCancelText, meetingConfirmText } from '../../shared/meetingConfirm';
import { type CalendarEvent, type RsvpAction } from '../../shared/types';
import { parseCreateMeeting } from '../../shared/validate';
import { type CalendarAccounts } from '../calendarAccounts';
import { type CalendarService } from '../calendarService';

import { NewCalendarTools, type NewToolDeps } from './calendarTools';
import { projectEvent } from './catalogProjection';
import { type ActiveCheck } from './toolTypes';

interface FactoryOptions {
    service: CalendarService;
    accounts?: CalendarAccounts;
    confirm: (options: Electron.MessageBoxOptions) => Promise<boolean>;
    english: () => boolean;
}

interface Resolved {
    calendar: CalendarService;
    rawId: string;
}

const ANSWER_LABELS: Record<
    RsvpAction,
    { ru: string; en: string; messageRu: string; messageEn: string }
> = {
    accept: {
        ru: 'Принять',
        en: 'Accept',
        messageRu: 'Ответить на приглашение: «принять»?',
        messageEn: 'Answer the invitation: accept?',
    },
    tentative: {
        ru: 'Под вопросом',
        en: 'Tentative',
        messageRu: 'Ответить на приглашение: «под вопросом»?',
        messageEn: 'Answer the invitation: tentative?',
    },
    decline: {
        ru: 'Отклонить',
        en: 'Decline',
        messageRu: 'Ответить на приглашение: «отклонить»?',
        messageEn: 'Answer the invitation: decline?',
    },
};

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
                return;
            }
        }
        return { calendar: service, rawId: event.id };
    };

    const dialog = async (
        text: { message: string; detail: string; buttons: [string, string] },
        type: 'question' | 'warning',
        check?: ActiveCheck,
    ): Promise<boolean> => {
        const approved = await confirm({
            type,
            title: 'OWA Widget',
            message: text.message,
            detail: text.detail,
            buttons: text.buttons,
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        });
        // The session may have been revoked or rotated while the dialog was open.
        if (approved) check?.();
        return approved;
    };

    const deps: NewToolDeps = {
        ownEmail: async (accountId) => calendarFor(accountId)?.ownAddress(),
        now: () => new Date(),
        findEvent(handle, ctx) {
            const raw = ctx.ids.rawIdOf(handle);
            if (!raw) return;
            const event = ctx.view.events.find((item) => item.id === raw);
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
        resolvePeople: async (query, accountId) =>
            calendarFor(accountId)?.resolvePeople(query) ?? [],
        org: async (email, accountId) => calendarFor(accountId)?.organizationHierarchy(email),
        profile: async (email, accountId) => calendarFor(accountId)?.personProfile(email),
        availability: async (req, accountId) => calendarFor(accountId)?.availability(req),
        async createMeeting(input, accountId, check) {
            const calendar = calendarFor(accountId);
            if (!calendar) throw new Error('Аккаунт не настроен');
            const validated = parseCreateMeeting(input, new Date());
            const text = meetingConfirmText(validated, options.english() ? 'en' : 'ru');
            if (!(await dialog(text, 'question', check))) return { status: 'cancelled' };
            await calendar.createMeeting(validated);
            return { status: 'created' };
        },
        async cancelMeeting(target, check) {
            const resolved = resolve(target.event);
            if (!resolved) throw new Error('Встреча не найдена');
            const before = await resolved.calendar.meetingBefore(resolved.rawId);
            const count = before.requiredAttendees.length + before.optionalAttendees.length;
            const text = meetingCancelText(before, count, options.english() ? 'en' : 'ru');
            if (!(await dialog(text, 'warning', check))) return { status: 'cancelled' };
            await resolved.calendar.cancelMeeting(before);
            return { status: 'cancelledMeeting' };
        },
        async respond(target, action: RsvpAction, message?: string, check?: ActiveCheck) {
            const resolved = resolve(target.event);
            if (!resolved) throw new Error('Встреча не найдена');
            const event = resolved.calendar.replyTarget(resolved.rawId);
            const text = respondText(event, action, options.english());
            if (!(await dialog(text, 'question', check)))
                throw new Error('Пользователь отменил ответ');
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
    const labels = ANSWER_LABELS[action];
    const answer = english ? labels.en : labels.ru;
    return {
        message: english ? labels.messageEn : labels.messageRu,
        detail: english
            ? `Meeting: ${event.title}\nThe organizer gets your answer by email.`
            : `Встреча: ${event.title}\nОрганизатор получит ваш ответ по почте.`,
        buttons: [english ? 'Cancel' : 'Отмена', answer],
    };
}
