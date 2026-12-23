import { EXCHANGE_SHOW_AS } from '../../shared/meetingOptions';
import { oneLine } from '../../shared/text';
import { type EditMeetingInput, type MeetingBefore } from '../../shared/types';

import { meetingBody } from './agenda';
import { attendees, soapInstant, timeZoneContext, xmlText } from './ewsFields';
import { type CreateOutcome, FAILURES } from './ewsResponses';
import { soapEnvelope } from './payloads';

// ---------- UpdateItem: changing a meeting that already exists ----------

/** The fields a change can touch, with the EWS path each one is addressed by. */
const FIELD_URI = {
    title: 'item:Subject',
    body: 'item:Body',
    start: 'calendar:Start',
    end: 'calendar:End',
    isAllDay: 'calendar:IsAllDayEvent',
    showAs: 'calendar:LegacyFreeBusyStatus',
    isPrivate: 'item:Sensitivity',
    location: 'calendar:Location',
    requiredAttendees: 'calendar:RequiredAttendees',
    optionalAttendees: 'calendar:OptionalAttendees',
} as const;

export type MeetingField = keyof typeof FIELD_URI;

const sameList = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase());

const tidy = (text: string) => oneLine(text, 1000);
const tidyBody = (text: string) => text.replaceAll(/\r\n?/g, '\n').trim();

/**
 * What actually differs between the meeting as it is and the meeting as the person just described it.
 * Only these fields are sent: an UpdateItem that re-sets every field would tell Exchange the meeting
 * changed even when nothing did, and everyone would get a pointless "updated" mail.
 *
 * Start and End travel together: moving one past the other would be refused, and Exchange recalculates
 * the series from both.
 */
export function changedFields(before: MeetingBefore, after: EditMeetingInput): MeetingField[] {
    const out: MeetingField[] = [];
    // The form tidies spaces and line breaks: that alone is not a change to mail everyone about.
    if (tidy(before.title) !== tidy(after.title)) out.push('title');
    // Opening the toolbar wraps the unmodified text in a one-element array.
    // Replacing an untouched Exchange body with that text would discard its original styles.
    if (
        after.agenda?.some((node) => typeof node !== 'string') ||
        tidyBody(before.body) !== tidyBody(after.body)
    )
        out.push('body');
    const timeMoved =
        Date.parse(before.start) !== Date.parse(after.start) ||
        Date.parse(before.end) !== Date.parse(after.end);
    if (timeMoved) out.push('start', 'end');
    if (!!before.isAllDay !== !!after.isAllDay) out.push('isAllDay');
    if ((before.showAs ?? 'busy') !== (after.showAs ?? 'busy')) out.push('showAs');
    if (!!before.isPrivate !== !!after.isPrivate) out.push('isPrivate');
    if (tidy(before.location) !== tidy(after.location)) out.push('location');
    if (!sameList(before.requiredAttendees, after.requiredAttendees)) out.push('requiredAttendees');
    if (!sameList(before.optionalAttendees, after.optionalAttendees)) out.push('optionalAttendees');
    return out;
}

/** The value of one field inside a CalendarItem, as `SetItemField` wants it. */
function fieldValue(field: MeetingField, m: EditMeetingInput): string {
    switch (field) {
        case 'title':
            return `<t:Subject>${xmlText(m.title)}</t:Subject>`;
        case 'body':
            return meetingBody(m, xmlText);
        case 'start':
            return `<t:Start>${soapInstant(m.start)}</t:Start>`;
        case 'end':
            return `<t:End>${soapInstant(m.end)}</t:End>`;
        case 'isAllDay':
            return `<t:IsAllDayEvent>${m.isAllDay === true}</t:IsAllDayEvent>`;
        case 'showAs':
            return `<t:LegacyFreeBusyStatus>${EXCHANGE_SHOW_AS[m.showAs ?? 'busy']}</t:LegacyFreeBusyStatus>`;
        case 'isPrivate':
            return `<t:Sensitivity>${m.isPrivate ? 'Private' : 'Normal'}</t:Sensitivity>`;
        case 'location':
            return `<t:Location>${xmlText(m.location)}</t:Location>`;
        case 'requiredAttendees':
            return attendees('RequiredAttendees', m.requiredAttendees) || '<t:RequiredAttendees/>';
        case 'optionalAttendees':
            return attendees('OptionalAttendees', m.optionalAttendees) || '<t:OptionalAttendees/>';
    }
}

/** Text and location that became empty are deleted rather than set to nothing, which EWS refuses. */
const clearable = (field: MeetingField, m: EditMeetingInput) =>
    (field === 'body' && !m.body) || (field === 'location' && !m.location);

/** Send changed fields only; verified versions use NeverOverwrite to reject a concurrent update. */
export function updateMeetingSoap(
    before: MeetingBefore,
    after: EditMeetingInput,
    fields: readonly MeetingField[],
    timeZoneId?: string,
): string {
    if (!fields.length) throw new Error('Нечего изменять');
    const withPeople =
        after.requiredAttendees.length + after.optionalAttendees.length > 0 ||
        before.requiredAttendees.length + before.optionalAttendees.length > 0;
    const zone = timeZoneContext(
        timeZoneId,
        (before.isAllDay || after.isAllDay) &&
            (fields.includes('start') || fields.includes('end') || fields.includes('isAllDay')),
    );
    const ck = before.changeKey ? ` ChangeKey="${xmlText(before.changeKey)}"` : '';
    const updates = fields
        .map((f) =>
            clearable(f, after)
                ? `<t:DeleteItemField><t:FieldURI FieldURI="${FIELD_URI[f]}"/></t:DeleteItemField>`
                : `<t:SetItemField><t:FieldURI FieldURI="${FIELD_URI[f]}"/><t:CalendarItem>${fieldValue(f, after)}</t:CalendarItem></t:SetItemField>`,
        )
        .join('');
    return soapEnvelope(
        `<m:UpdateItem MessageDisposition="SaveOnly" ConflictResolution="${before.occurrence ? 'NeverOverwrite' : 'AutoResolve'}" SendMeetingInvitationsOrCancellations="${withPeople ? 'SendToAllAndSaveCopy' : 'SendToNone'}">
      <m:ItemChanges>
        <t:ItemChange>
          <t:ItemId Id="${xmlText(before.id)}"${ck}/>
          <t:Updates>${updates}</t:Updates>
        </t:ItemChange>
      </m:ItemChanges>
    </m:UpdateItem>`,
        zone,
    );
}

/**
 * EWS cancellation: a `CancelCalendarItem` that refers to the meeting. `SendAndSaveCopy` is what puts
 * the "cancelled" notice in every attendee's mailbox — the meeting is not merely deleted from one
 * calendar, which would leave it standing in everybody else's.
 */
export function cancelMeetingSoap(id: string, changeKey: string | undefined): string {
    const ck = changeKey ? ` ChangeKey="${xmlText(changeKey)}"` : '';
    return soapEnvelope(`<m:CreateItem MessageDisposition="SendAndSaveCopy">
      <m:Items>
        <t:CancelCalendarItem>
          <t:ReferenceItemId Id="${xmlText(id)}"${ck}/>
        </t:CancelCalendarItem>
      </m:Items>
    </m:CreateItem>`);
}

const UPDATE_FAILURES: Record<string, string> = {
    ErrorIrresolvableConflict: 'Встречу изменил кто-то ещё. Обновите календарь и повторите',
    ErrorStaleObject: 'Встречу изменил кто-то ещё. Обновите календарь и повторите',
    ErrorItemNotFound: 'Встреча больше не найдена на сервере — возможно, её уже удалили',
    ErrorCannotDeleteObject: 'Exchange не дал изменить эту встречу',
    ErrorIncorrectUpdatePropertyCount: 'Exchange не принял это изменение',
};

/** A message for the person about a change that did not go through: never the server's own text. */
export function updateFailureText(o: Extract<CreateOutcome, { ok: false }>): string {
    if (o.code && UPDATE_FAILURES[o.code]) return UPDATE_FAILURES[o.code];
    if (o.code && FAILURES[o.code]) return FAILURES[o.code];
    if (o.code) return `Exchange не изменил встречу (${o.code})`;
    if (o.kind === 'unexpected')
        return 'Сервер вернул неожиданный ответ. Проверьте календарь, прежде чем менять встречу ещё раз';
    return 'Exchange не изменил встречу';
}
