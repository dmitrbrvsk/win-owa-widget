import { type ReplyOptions, type RsvpAction } from '../../shared/types';
import { log } from '../log';

import { jsonObject } from './boundedJson';
import { ewsHead } from './ewsResponses';
import { OwaError } from './http';
import { parseOwaJson } from './json';
import { calendarItemSoap, GET_ITEM_ACTION, verifyCancelled } from './occurrence';
import { type OwaTransport } from './owaTransport';
import {
    escapeXml,
    header,
    isStaleChangeKeyCode,
    parseRsvpResponse,
    rsvpElementName,
    rsvpFailureText,
    rsvpSoap,
    soapEnvelope,
} from './payloads';
import { windowsTimezoneId } from './timezone';

export async function removeCancelled(
    transport: OwaTransport,
    id: string,
    changeKey: string,
    check?: () => void,
) {
    const info = await transport.ews(calendarItemSoap(id), GET_ITEM_ACTION, 'GetItem', 30_000);
    verifyCancelled(info.text(), id, changeKey);
    const soap = soapEnvelope(
        `<m:DeleteItem DeleteType="MoveToDeletedItems" SendMeetingCancellations="SendToNone" SuppressReadReceipts="true"><m:ItemIds><t:ItemId Id="${escapeXml(id)}" ChangeKey="${escapeXml(changeKey)}"/></m:ItemIds></m:DeleteItem>`,
    );
    const result = await transport.ews(
        soap,
        '"http://schemas.microsoft.com/exchange/services/2006/messages/DeleteItem"',
        'DeleteItem',
        30_000,
        { check },
    );
    const outcome = ewsHead(result.text());
    if (outcome.fault || outcome.responseClass !== 'Success' || outcome.code !== 'NoError')
        throw new OwaError('server', 'Exchange не подтвердил удаление встречи');
}

export async function respondToEvent(
    transport: OwaTransport,
    {
        itemId,
        changeKey,
        action,
        options,
        message,
    }: {
        itemId: string;
        changeKey?: string;
        action: RsvpAction;
        options?: ReplyOptions;
        message?: string;
    },
) {
    if (!options || (!options.series && options.notify)) {
        if (!transport.hasSession) await transport.authenticate(); // a GET first: some servers drop a POST on a fresh NTLM connection
        const call = (ck?: string) =>
            transport.send({
                method: 'POST',
                url: transport.url('/EWS/Exchange.asmx'),
                headers: {
                    'Content-Type': 'text/xml; charset=utf-8',
                    SOAPAction:
                        '"http://schemas.microsoft.com/exchange/services/2006/messages/CreateItem"',
                },
                body: rsvpSoap(itemId, ck, action, message),
                timeoutMs: 20_000,
            });

        const res = await transport.withSession(() => call(changeKey), rsvpElementName(action));
        let outcome = parseRsvpResponse(res.text());
        if (!outcome.ok && changeKey && outcome.code && isStaleChangeKeyCode(outcome.code)) {
            outcome = parseRsvpResponse(
                (await transport.withSession(() => call(), rsvpElementName(action))).text(),
            );
        }
        if (outcome.ok) return;
        // The log says an answer failed, never what it said: the message is the person's own words.
        log.warn(
            `respond: ${rsvpElementName(action)} not confirmed (${outcome.code ?? 'answer not readable'})`,
        );
        throw new OwaError('server', rsvpFailureText(outcome.code));
    }
    const actionName = 'RespondToCalendarEvent';
    const eventId = options.series
        ? { __type: 'RecurringMasterItemId:#Exchange', OccurrenceId: itemId }
        : { __type: 'ItemId:#Exchange', Id: itemId };
    const notes =
        options.notify && message
            ? `<div>${escapeXml(message).replaceAll('\n', '<br>')}</div>`
            : '';
    const payload = {
        __type: 'RespondToCalendarEventJsonRequest:#Exchange',
        Header: header('Exchange2013', (await windowsTimezoneId()) ?? 'UTC'),
        Body: {
            __type: 'RespondToCalendarEventRequest:#Exchange',
            EventId: { ...eventId, ChangeKey: changeKey },
            Response: { accept: 'Accept', tentative: 'Tentative', decline: 'Decline' }[action],
            Notes: { __type: 'BodyContentType:#Exchange', BodyType: 'HTML', Value: notes },
            SendResponse: options.notify,
        },
    };
    const res = await transport.withSession(
        () => transport.service(actionName, payload, 'body'),
        actionName,
    );
    const body = jsonObject(jsonObject(parseOwaJson(res.text()))?.Body);
    if (body?.ResponseCode !== 'NoError' || body.ResponseClass === 'Error')
        throw new OwaError('server', 'Exchange не подтвердил ответ на приглашение');
}
