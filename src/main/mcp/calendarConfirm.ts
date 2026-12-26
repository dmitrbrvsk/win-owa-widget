// The native questions of the calendar MCP tools. The text of a meeting or an answer may be written
// by an assistant that has read a stranger's invitation, so nothing that will be sent is shortened:
// every recipient, the whole description and the whole comment are shown, over several pages if needed.
import { MAX_REPLY_COMMENT } from '../../shared/limits';
import { McpToolError } from '../../shared/mcpErrors';
import {
    cancellationRecipients,
    type ConfirmLang,
    meetingCancelText,
    meetingConfirmText,
} from '../../shared/meetingConfirm';
import { hasHiddenChars, oneLine } from '../../shared/text';
import {
    type CalendarEvent,
    type CreateMeetingInput,
    type MeetingBefore,
    type RsvpAction,
} from '../../shared/types';

import { pagedDialogs } from './dialogPages';

const ANSWERS: Record<RsvpAction, { ru: string; en: string }> = {
    accept: { ru: 'Принять', en: 'Accept' },
    tentative: { ru: 'Под вопросом', en: 'Tentative' },
    decline: { ru: 'Отклонить', en: 'Decline' },
};

const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();

/** One address per line; people outside the user's own domain go first and are marked. */
export function recipientLines(
    meeting: CreateMeetingInput | MeetingBefore,
    own: string | undefined,
    en: boolean,
) {
    const home = own?.includes('@') ? domainOf(own) : undefined;
    const rows = [
        ...meeting.requiredAttendees.map((email) => ({ email, optional: false })),
        ...meeting.optionalAttendees.map((email) => ({ email, optional: true })),
    ].map((row) => ({ ...row, external: home !== undefined && domainOf(row.email) !== home }));
    return rows
        .toSorted((a, b) => Number(b.external) - Number(a.external))
        .map(({ email, optional, external }) => {
            const notes = [
                ...(external ? [en ? 'another domain' : 'другой домен'] : []),
                ...(home ? [] : [en ? 'domain not verified' : 'домен не проверен']),
                ...(optional ? [en ? 'optional' : 'необязательный'] : []),
            ];
            return `• ${email}${notes.length ? ` (${notes.join(', ')})` : ''}`;
        });
}

export function createDialogs(
    meeting: CreateMeetingInput,
    lang: ConfirmLang,
    account?: string,
    own?: string,
) {
    const en = lang === 'en';
    const people = recipientLines(meeting, own, en);
    return pagedDialogs({
        type: 'question',
        ...meetingConfirmText(meeting, lang, undefined, people),
        account,
        en,
    });
}

export function cancelDialogs(
    before: MeetingBefore,
    lang: ConfirmLang,
    account?: string,
    own?: string,
) {
    const en = lang === 'en';
    const text = meetingCancelText(before, cancellationRecipients(before), lang);
    const unknown = before.withoutEmail?.length ?? 0;
    const detail = [
        text.detail,
        ...recipientLines(before, own, en),
        ...(unknown
            ? [
                  en
                      ? `Additional attendees without an SMTP address: ${unknown}`
                      : `Еще участников без SMTP-адреса: ${unknown}`,
              ]
            : []),
    ].join('\n');
    return pagedDialogs({ type: 'warning', ...text, detail, account, en });
}

/** The comment exactly as it will be shown and sent; hidden characters are refused, not dropped. */
export function replyComment(raw: string | undefined): string | undefined {
    const comment = raw?.replaceAll(/\r\n?/g, '\n').trim();
    if (!comment) return undefined;
    if (comment.length > MAX_REPLY_COMMENT)
        throw new McpToolError(
            'invalid_argument',
            `comment is limited to ${MAX_REPLY_COMMENT} characters`,
        );
    if (hasHiddenChars(comment))
        throw new McpToolError('invalid_argument', 'Invalid control characters in comment.');
    return comment;
}

interface Answer {
    event: CalendarEvent;
    /** Already hidden in privacy mode. */
    title: string;
    action: RsvpAction;
    comment?: string;
}

export function answerDialogs(answer: Answer, lang: ConfirmLang, account?: string) {
    const { event, title, action, comment } = answer;
    const en = lang === 'en';
    const label = ANSWERS[action][lang];
    const buttons: [string, string] = [en ? 'Cancel' : 'Отмена', label];
    const meeting = `${en ? 'Meeting' : 'Встреча'}: ${title}`;
    if (!comment)
        return pagedDialogs({
            type: 'question',
            message: en
                ? `Answer the invitation: ${label.toLowerCase()}?`
                : `Ответить на приглашение: «${label.toLowerCase()}»?`,
            account,
            detail: `${meeting}\n${en ? 'The organizer gets your answer by email.' : 'Организатор получит ваш ответ по почте.'}`,
            buttons,
            en,
        });
    // Words leave the computer: whom they go to is shown even in privacy mode.
    const name = oneLine(event.organizer ?? '', 120);
    const email = oneLine(event.organizerEmail ?? '', 256);
    const unknown = en
        ? 'Exchange did not provide the organizer’s email address.'
        : 'Exchange не сообщил адрес организатора.';
    const who = [name, email ? `<${email}>` : unknown].filter(Boolean).join(' ');
    return pagedDialogs({
        type: 'question',
        message: en
            ? `Answer “${label}” and send the organizer this comment?`
            : `Ответить «${label}» и отправить организатору комментарий?`,
        account,
        detail: [
            meeting,
            `${en ? 'Organizer' : 'Организатор'}: ${who}`,
            en
                ? 'If you did not ask for this comment, press Cancel.'
                : 'Если вы не просили отправить этот комментарий, нажмите «Отмена».',
            '',
            `${en ? 'Comment' : 'Комментарий'}:`,
            comment,
        ].join('\n'),
        buttons: [buttons[0], en ? 'Send' : 'Отправить'],
        en,
    });
}
