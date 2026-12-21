// EWS (/EWS/Exchange.asmx) requests and answers for "Create meeting": CreateItem of a CalendarItem
// and ResolveNames for the recipients' directory lookup. Pure functions, unit-tested; the transport,
// the session and the headers are the OwaClient's (the same path as the RSVP in `respond()`).
import { EXCHANGE_SHOW_AS } from '../../shared/meetingOptions';
import { type CreateMeetingInput } from '../../shared/types';

import {
    attendees,
    recurrenceXml,
    SOAP_NS,
    soapInstant,
    timeZoneContext,
    xmlText,
} from './ewsFields';

export {
    CREATE_ITEM_ACTION,
    RESOLVE_NAMES_ACTION,
    UPDATE_ITEM_ACTION,
    xmlText,
    recurrenceXml,
} from './ewsFields';
export {
    type CreateOutcome,
    parseCreateItemResponse,
    isTimeZoneCode,
    createFailureText,
    deliveryUncertain,
} from './ewsResponses';
export {
    type ResolveResult,
    resolveNamesSoap,
    parseResolveNames,
    RESOLVE_QUIET_CODES,
} from './ewsDirectory';
export {
    type MeetingField,
    changedFields,
    updateMeetingSoap,
    cancelMeetingSoap,
    updateFailureText,
} from './ewsChanges';

/**
 * EWS `CreateItem` of one `CalendarItem`. With recipients, `SendToAllAndSaveCopy` sends the
 * invitations and keeps the meeting in the organizer's calendar; without, `SendToNone` only saves it.
 *
 * Start and End are UTC instants. The Windows zone determines the organizer's calendar
 * dates and is mandatory for all-day events. EWS expects fields in schema order.
 */
export function createMeetingSoap(m: CreateMeetingInput, timeZoneId?: string): string {
    const withPeople = m.requiredAttendees.length + m.optionalAttendees.length > 0;
    const zone = timeZoneContext(timeZoneId, m.isAllDay);
    const parts = [
        `<t:Subject>${xmlText(m.title)}</t:Subject>`,
        ...(m.isPrivate === undefined
            ? []
            : [`<t:Sensitivity>${m.isPrivate ? 'Private' : 'Normal'}</t:Sensitivity>`]),
        m.body ? `<t:Body BodyType="Text">${xmlText(m.body)}</t:Body>` : '',
        `<t:Start>${soapInstant(m.start)}</t:Start>`,
        `<t:End>${soapInstant(m.end)}</t:End>`,
        ...(m.isAllDay === undefined ? [] : [`<t:IsAllDayEvent>${m.isAllDay}</t:IsAllDayEvent>`]),
        `<t:LegacyFreeBusyStatus>${EXCHANGE_SHOW_AS[m.showAs ?? 'busy']}</t:LegacyFreeBusyStatus>`,
        m.location ? `<t:Location>${xmlText(m.location)}</t:Location>` : '',
        attendees('RequiredAttendees', m.requiredAttendees),
        attendees('OptionalAttendees', m.optionalAttendees),
        recurrenceXml(m.recurrence, m.start),
    ].filter(Boolean);
    return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ${SOAP_NS}>
  <soap:Header>
    <t:RequestServerVersion Version="Exchange2013_SP1"/>${zone}
  </soap:Header>
  <soap:Body>
    <m:CreateItem SendMeetingInvitations="${withPeople ? 'SendToAllAndSaveCopy' : 'SendToNone'}">
      <m:Items>
        <t:CalendarItem>
          ${parts.join('\n          ')}
        </t:CalendarItem>
      </m:Items>
    </m:CreateItem>
  </soap:Body>
</soap:Envelope>`;
}
