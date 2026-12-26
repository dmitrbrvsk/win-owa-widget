import { type ReplyOptions, type RsvpAction } from '../../shared/types';
import { log } from '../log';

import { jsonObject } from './bounded-json';
import { OwaError } from './http';
import { parseOwaJson } from './json';
import { calendarItemSoap, GET_ITEM_ACTION, verifyCancelled } from './occurrence';
import { type OwaTransport } from './owa-transport';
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
import { xmlAttr, xmlTokens } from './xml';

const DELETE_RESULT = 'DeleteItemResponseMessage';
const DELETE_PATH = 'Envelope/Body/DeleteItemResponse/ResponseMessages/DeleteItemResponseMessage';

function confirmedDeletion(xml: string) {
    const stack: string[] = [];
    let messages = 0;
    let codes = 0;
    let roots = 0;
    let code = '';
    for (const node of xmlTokens(xml)) {
        if (node.t === 'close') {
            if (stack.pop() !== node.name) return false;
        } else if (node.t === 'open') {
            if (stack.length > 32 || node.name === 'Fault') return false;
            if (!stack.length) roots += 1;
            const parent = stack.at(-1);
            stack.push(node.name);
            if (node.name.endsWith('ResponseMessage')) {
                if (
                    ![DELETE_RESULT, DELETE_PATH].includes(stack.join('/')) ||
                    xmlAttr(node.attrs, 'ResponseClass') !== 'Success'
                )
                    return false;
                messages += 1;
            }
            if (node.name === 'ResponseCode') {
                if (parent !== DELETE_RESULT) return false;
                codes += 1;
            }
            if (node.selfClosing) stack.pop();
        } else if (stack.at(-1) === 'ResponseCode') code += node.text;
    }
    return (
        roots === 1 && !stack.length && messages === 1 && codes === 1 && code.trim() === 'NoError'
    );
}

export async function removeCancelled(
    transport: OwaTransport,
    id: string,
    changeKey: string | undefined,
    check?: () => void,
) {
    const info = await transport.ews(calendarItemSoap(id), GET_ITEM_ACTION, 'GetItem', 30_000);
    const current = verifyCancelled(info.text(), id, changeKey);
    const soap = soapEnvelope(
        `<m:DeleteItem DeleteType="MoveToDeletedItems" SendMeetingCancellations="SendToNone" SuppressReadReceipts="true"><m:ItemIds><t:ItemId Id="${escapeXml(id)}" ChangeKey="${escapeXml(current)}"/></m:ItemIds></m:DeleteItem>`,
    );
    const result = await transport.ews(
        soap,
        '"http://schemas.microsoft.com/exchange/services/2006/messages/DeleteItem"',
        'DeleteItem',
        30_000,
        { check },
    );
    if (!confirmedDeletion(result.text()))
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
