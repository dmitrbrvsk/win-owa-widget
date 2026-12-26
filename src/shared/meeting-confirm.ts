import {
    attendeesRu,
    changeLine,
    confirmationOptions,
    type ConfirmLang,
    type ConfirmText,
    formatWhen,
    MAX_BODY_SHOWN,
    MAX_FIELD_SHOWN,
    MAX_LISTED_RECIPIENTS,
    meetingWhen,
    optionChanges,
    recurrenceText,
    shown,
} from './confirmation-fields';
import { pastStartNotice } from './past-start';
import { type CreateMeetingInput, type EditMeetingInput, type MeetingBefore } from './types';

export {
    type ConfirmLang,
    MAX_LISTED_RECIPIENTS,
    MAX_BODY_SHOWN,
    MAX_FIELD_SHOWN,
    type ConfirmText,
    formatWhen,
    recurrenceText,
} from './confirmation-fields';

function invitationDetails(
    m: CreateMeetingInput,
    lang: ConfirmLang,
    timeZone?: string,
    full = false,
) {
    const field = (value: string) => (full ? value : shown(value, MAX_FIELD_SHOWN, lang === 'ru'));
    const ru = lang !== 'en';
    const recurrence = recurrenceText(m, lang, timeZone);
    return [
        `${ru ? 'Тема' : 'Subject'}: ${field(m.title)}`,
        `${ru ? 'Когда' : 'When'}: ${meetingWhen(m, lang, timeZone)}`,
        ...pastStartNotice(m, ru),
        ...confirmationOptions(m, lang),
        ...(m.location ? [`${ru ? 'Место' : 'Location'}: ${field(m.location)}`] : []),
        // The description goes out with the invitation too, so its beginning is shown (one line, clipped).
        ...(!full && m.body.trim()
            ? [`${ru ? 'Описание' : 'Description'}: ${shown(m.body, MAX_BODY_SHOWN, ru)}`]
            : []),
        // A series puts the meeting in every attendee's calendar many times: it is said before the list of them.
        ...(recurrence ? [`${ru ? 'Повторяется' : 'Repeats'}: ${recurrence}`] : []),
    ];
}

export function meetingConfirmText(
    m: CreateMeetingInput,
    lang: ConfirmLang,
    timeZone?: string,
    /** Native multi-page reviews include every address and put the full body last. */
    fullRecipients?: readonly string[],
): ConfirmText {
    const ru = lang !== 'en';
    const recipients = [
        ...m.requiredAttendees.map((a) => ({ a, optional: false })),
        ...m.optionalAttendees.map((a) => ({ a, optional: true })),
    ];
    const n = recipients.length;
    const listed =
        fullRecipients ??
        recipients
            .slice(0, MAX_LISTED_RECIPIENTS)
            .map(
                ({ a, optional }) =>
                    `• ${a}${optional ? (ru ? ' (необязательный)' : ' (optional)') : ''}`,
            );
    const rest = n - listed.length;
    const lines = [
        ...invitationDetails(m, lang, timeZone, fullRecipients !== undefined),
        '',
        n > 0
            ? ru
                ? `Получат приглашение (${n}):`
                : `Will be invited (${n}):`
            : ru
              ? 'Участников нет: встреча будет только в вашем календаре.'
              : 'No attendees: the appointment stays in your own calendar.',
        ...listed,
        ...(rest > 0 ? [ru ? `… и ещё ${rest}` : `… and ${rest} more`] : []),
        '',
        n === 0
            ? ru
                ? 'Если вы не создавали эту встречу, нажмите «Отмена».'
                : 'If you did not create this appointment, press Cancel.'
            : ru
              ? 'Приглашения уйдут от вашего имени сразу после нажатия «Отправить». Если вы не создавали эту встречу, нажмите «Отмена».'
              : 'The invitations go out in your name as soon as you press Send. If you did not create this meeting, press Cancel.',
        ...(fullRecipients && m.body ? ['', ru ? 'Описание:' : 'Description:', m.body] : []),
    ];
    return {
        message:
            n === 0
                ? ru
                    ? 'Добавить встречу в ваш календарь?'
                    : 'Add the appointment to your calendar?'
                : ru
                  ? `Отправить приглашение ${n} ${attendeesRu(n)}?`
                  : `Send an invitation to ${n} ${n === 1 ? 'attendee' : 'attendees'}?`,
        detail: lines.join('\n'),
        buttons:
            n === 0
                ? ru
                    ? ['Отмена', 'Сохранить']
                    : ['Cancel', 'Save']
                : ru
                  ? ['Отмена', 'Отправить']
                  : ['Cancel', 'Send'],
    };
}

function attendeeChanges(before: MeetingBefore, after: EditMeetingInput, ru: boolean) {
    const previous = before.requiredAttendees.concat(before.optionalAttendees);
    const current = after.requiredAttendees.concat(after.optionalAttendees);
    const previousEmails = new Set(previous.map((email) => email.toLowerCase()));
    const currentEmails = new Set(current.map((email) => email.toLowerCase()));
    const added = current.filter((email) => !previousEmails.has(email.toLowerCase()));
    const removed = previous.filter((email) => !currentEmails.has(email.toLowerCase()));
    const lines: string[] = [];
    if (added.length)
        lines.push(
            `${ru ? 'Добавлены' : 'Added'}: ${added.slice(0, MAX_LISTED_RECIPIENTS).join(', ')}${added.length > MAX_LISTED_RECIPIENTS ? (ru ? ` и ещё ${added.length - MAX_LISTED_RECIPIENTS}` : ` and ${added.length - MAX_LISTED_RECIPIENTS} more`) : ''}`,
        );
    if (removed.length)
        lines.push(
            `${ru ? 'Больше не приглашены' : 'No longer invited'}: ${removed.slice(0, MAX_LISTED_RECIPIENTS).join(', ')}${removed.length > MAX_LISTED_RECIPIENTS ? (ru ? ` и ещё ${removed.length - MAX_LISTED_RECIPIENTS}` : ` and ${removed.length - MAX_LISTED_RECIPIENTS} more`) : ''}`,
        );
    return lines;
}

/**
 * "Send the change?" — built, like every other dialog here, from what will actually be sent: the
 * fields that differ, the old and the new time when it moved, and how many people are told.
 */
export function meetingChangeText(
    before: MeetingBefore,
    after: EditMeetingInput,
    fields: readonly string[],
    lang: ConfirmLang,
    timeZone?: string,
): ConfirmText {
    const ru = lang !== 'en';
    const count = after.requiredAttendees.length + after.optionalAttendees.length;
    const lines: string[] = [
        `${ru ? 'Встреча' : 'Meeting'}: ${shown(before.title, MAX_FIELD_SHOWN, ru)}`,
    ];
    if (fields.includes('title'))
        lines.push(changeLine(ru ? 'Новая тема' : 'New subject', before.title, after.title, ru));
    if (fields.includes('start')) {
        lines.push(
            `${ru ? 'Было' : 'Was'}: ${meetingWhen(before, lang, timeZone)}`,
            `${ru ? 'Станет' : 'Becomes'}: ${meetingWhen(after, lang, timeZone)}`,
        );
    }
    lines.push(
        ...pastStartNotice(after, ru, {
            start: before.start,
            emails: before.requiredAttendees.concat(before.optionalAttendees),
        }),
        ...optionChanges(before, after, fields, lang),
    );
    if (fields.includes('location'))
        lines.push(changeLine(ru ? 'Место' : 'Location', before.location, after.location, ru));
    if (fields.includes('body'))
        lines.push(ru ? 'Описание изменено' : 'The description has changed');
    lines.push(
        ...attendeeChanges(before, after, ru),
        '',
        count > 0
            ? ru
                ? `Об изменении узнают все приглашённые (${count}), включая тех, кого вы только что добавили или убрали. Если вы не меняли эту встречу, нажмите «Отмена».`
                : `Everyone invited (${count}) is told about the change, including anyone just added or removed. If you did not change this meeting, press Cancel.`
            : ru
              ? 'Участников нет: изменение останется в вашем календаре.'
              : 'There are no attendees: the change stays in your own calendar.',
    );
    return {
        message: ru ? 'Сохранить изменения встречи?' : 'Save the changes to the meeting?',
        detail: lines.join('\n'),
        buttons: ru ? ['Отмена', 'Сохранить'] : ['Cancel', 'Save'],
    };
}

/** Exchange cancels by item id, including guests without an SMTP address. */
export function cancellationRecipients(before: MeetingBefore): number {
    return (
        before.requiredAttendees.length +
        before.optionalAttendees.length +
        (before.withoutEmail?.length ?? 0)
    );
}

/** "Call the meeting off?" — the one dialog where pressing the second button mails everybody at once. */
export function meetingCancelText(
    before: MeetingBefore,
    count: number,
    lang: ConfirmLang,
    timeZone?: string,
): ConfirmText {
    const ru = lang !== 'en';
    const lines = [
        `${ru ? 'Встреча' : 'Meeting'}: ${shown(before.title, MAX_FIELD_SHOWN, ru)}`,
        `${ru ? 'Когда' : 'When'}: ${formatWhen(before.start, before.end, lang, timeZone)}`,
        ...(before.location
            ? [`${ru ? 'Место' : 'Location'}: ${shown(before.location, MAX_FIELD_SHOWN, ru)}`]
            : []),
        '',
        count > 0
            ? ru
                ? `Встреча будет отменена, и ${count} ${attendeesRu(count)} придёт уведомление об отмене. Вернуть её будет нельзя — только создать заново.`
                : `The meeting will be cancelled and ${count} ${count === 1 ? 'attendee' : 'attendees'} will be notified. You cannot undo this cancellation.`
            : ru
              ? 'Участников нет: встреча просто исчезнет из вашего календаря.'
              : 'There are no attendees: the meeting simply leaves your calendar.',
    ];
    return {
        message: ru ? 'Отменить встречу?' : 'Call the meeting off?',
        detail: lines.join('\n'),
        buttons: ru ? ['Не отменять', 'Отменить встречу'] : ['Keep it', 'Cancel the meeting'],
    };
}
