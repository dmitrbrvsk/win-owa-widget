// Verify the server-side item type before using an occurrence ID in UpdateItem.
// Never substitute a recurring master ID or infer the type from the calendar-view flag.
import { xmlText } from './ewsMeeting';
import { xmlAttr, xmlTokens } from './xml';

export const GET_ITEM_ACTION =
    '"http://schemas.microsoft.com/exchange/services/2006/messages/GetItem"';
export function occurrenceSoap(id: string): string {
    return `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"><soap:Header><t:RequestServerVersion Version="Exchange2010_SP2"/></soap:Header><soap:Body><m:GetItem><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties><t:FieldURI FieldURI="calendar:CalendarItemType"/></t:AdditionalProperties></m:ItemShape><m:ItemIds><t:ItemId Id="${xmlText(id)}"/></m:ItemIds></m:GetItem></soap:Body></soap:Envelope>`;
}
function isSingleItem(
    stack: string[],
    success: boolean,
    messages: number,
    count: number,
    code: string,
): boolean {
    return !stack.length && success && messages === 1 && count === 1 && code.trim() === 'NoError';
}
export function verifiedOccurrence(xml: string, expected: string): string {
    const stack: string[] = [];
    let success = false;
    let code = '';
    let kind = '';
    let id = '';
    let changeKey = '';
    let count = 0;
    let messages = 0;
    for (const token of xmlTokens(xml)) {
        if (token.t === 'open') {
            const parent = stack.at(-1);
            if (token.name === 'GetItemResponseMessage') {
                messages += 1;
                success = xmlAttr(token.attrs, 'ResponseClass') === 'Success';
            }
            if (token.name === 'CalendarItem' && parent === 'Items') count += 1;
            if (token.name === 'ItemId' && parent === 'CalendarItem') {
                id = xmlAttr(token.attrs, 'Id') ?? '';
                changeKey = xmlAttr(token.attrs, 'ChangeKey') ?? '';
            }
            if (!token.selfClosing) stack.push(token.name);
        } else if (token.t === 'close') {
            if (stack.pop() !== token.name) throw new Error('Invalid Exchange response');
        } else if (stack.slice(-2).join('/') === 'GetItemResponseMessage/ResponseCode')
            code += token.text;
        else if (stack.slice(-2).join('/') === 'CalendarItem/CalendarItemType') kind += token.text;
    }
    if (
        !isSingleItem(stack, success, messages, count, code) ||
        id !== expected ||
        !changeKey ||
        !['Occurrence', 'Exception'].includes(kind.trim())
    )
        throw new Error(
            'Exchange не подтвердил отдельный повтор встречи. Изменение серии заблокировано.',
        );
    return changeKey;
}
