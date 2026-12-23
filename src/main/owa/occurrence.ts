// Verify the server-side item type before any UpdateItem. The calendar-view flag can be absent.
import { xmlText } from './ewsMeeting';
import { xmlAttr, xmlTokens } from './xml';

export const GET_ITEM_ACTION =
    '"http://schemas.microsoft.com/exchange/services/2006/messages/GetItem"';
export function calendarItemSoap(id: string): string {
    return `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"><soap:Header><t:RequestServerVersion Version="Exchange2010_SP2"/></soap:Header><soap:Body><m:GetItem><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties><t:FieldURI FieldURI="calendar:CalendarItemType"/><t:FieldURI FieldURI="calendar:IsCancelled"/></t:AdditionalProperties></m:ItemShape><m:ItemIds><t:ItemId Id="${xmlText(id)}"/></m:ItemIds></m:GetItem></soap:Body></soap:Envelope>`;
}
const RESPONSE = 'Envelope/Body/GetItemResponse/ResponseMessages/GetItemResponseMessage';
const ITEM = `${RESPONSE}/Items/CalendarItem`;
const CODE = `${RESPONSE}/ResponseCode`;
const ID = `${ITEM}/ItemId`;
const KIND = `${ITEM}/CalendarItemType`;

function confirmedItem(
    stack: string[],
    success: boolean,
    code: string,
    counts: Record<string, number>,
) {
    return (
        !stack.length &&
        success &&
        code.trim() === 'NoError' &&
        Object.values(counts).every((count) => count === 1)
    );
}
function calendarItemFromXml(xml: string) {
    const stack: string[] = [];
    const counts = { message: 0, code: 0, item: 0, id: 0, kind: 0 };
    let cancelled = '';
    let cancellationFields = 0;
    let success = false;
    let code = '';
    let kind = '';
    let id = '';
    let changeKey = '';
    for (const token of xmlTokens(xml)) {
        const parent = stack.length <= 8 ? stack.join('/') : '';
        if (token.t === 'open') {
            const path = parent ? `${parent}/${token.name}` : token.name;
            switch (path) {
                case RESPONSE:
                    counts.message += 1;
                    success = xmlAttr(token.attrs, 'ResponseClass') === 'Success';
                    break;
                case CODE:
                    counts.code += 1;
                    break;
                case ITEM:
                    counts.item += 1;
                    break;
                case ID:
                    counts.id += 1;
                    id = xmlAttr(token.attrs, 'Id') ?? '';
                    changeKey = xmlAttr(token.attrs, 'ChangeKey') ?? '';
                    break;
                case `${ITEM}/IsCancelled`:
                    cancellationFields += 1;
                    break;
                case KIND:
                    counts.kind += 1;
                    break;
                default:
                    break;
            }
            if (!token.selfClosing) stack.push(token.name);
        } else if (token.t === 'close') {
            if (stack.pop() !== token.name) throw new Error('Invalid Exchange response');
        } else {
            switch (parent) {
                case CODE: {
                    code += token.text;
                    break;
                }
                case `${ITEM}/IsCancelled`: {
                    cancelled += token.text;
                    break;
                }
                case KIND: {
                    kind += token.text;
                    break;
                }
                default:
                    break;
            }
        }
    }
    const confirmed = confirmedItem(stack, success, code, counts);
    return {
        confirmed,
        cancelled: cancellationFields === 1 && cancelled.trim() === 'true',
        kind: kind.trim(),
        id,
        changeKey,
    };
}

export function verifyCancelled(xml: string, expected: string, key: string) {
    const item = calendarItemFromXml(xml);
    if (
        !item.confirmed ||
        !item.cancelled ||
        !key ||
        item.id !== expected ||
        item.changeKey !== key ||
        !['Single', 'Occurrence', 'Exception'].includes(item.kind)
    )
        throw new Error('Exchange не подтвердил отмену этой версии встречи');
}

export function verifiedCalendarItem(
    xml: string,
    expected: string,
): { changeKey: string; occurrence: boolean } {
    const { confirmed, kind, id, changeKey } = calendarItemFromXml(xml);
    if (
        !confirmed ||
        id !== expected ||
        !changeKey ||
        !['Single', 'Occurrence', 'Exception'].includes(kind)
    )
        throw new Error(
            'Exchange не подтвердил, что встречу можно изменить отдельно. Изменение серии заблокировано.',
        );
    return { changeKey, occurrence: kind !== 'Single' };
}
