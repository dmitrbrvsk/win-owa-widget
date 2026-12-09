import { isEmail } from '../../shared/email';
import {
    MAIL_BODY_LIMIT,
    MAIL_PAGE_SIZE,
    type MailAddress,
    type MailDelivery,
    mailId,
    type MailMessage,
    mailOffset,
    type MailPage,
    parseMailDraft,
} from '../../shared/mail';

import { xmlText } from './ewsMeeting';
import { xmlAttr, xmlTokens } from './xml';

const NS =
    'xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"';
export class MailRejectedError extends Error {}
export { MailDeliveryUncertainError } from './mailDeliveryError';
export const MAIL_FIND_ACTION =
    '"http://schemas.microsoft.com/exchange/services/2006/messages/FindItem"';
export const MAIL_GET_ACTION =
    '"http://schemas.microsoft.com/exchange/services/2006/messages/GetItem"';
export const MAIL_SEND_ACTION =
    '"http://schemas.microsoft.com/exchange/services/2006/messages/CreateItem"';
const envelope = (body: string) =>
    `<?xml version="1.0" encoding="utf-8"?><soap:Envelope ${NS}><soap:Header><t:RequestServerVersion Version="Exchange2010_SP2"/></soap:Header><soap:Body>${body}</soap:Body></soap:Envelope>`;
const fields = [
    'item:Subject',
    'item:DateTimeReceived',
    'item:HasAttachments',
    'message:From',
    'message:IsRead',
];
const properties = (names: string[]) =>
    `<t:AdditionalProperties>${names.map((n) => `<t:FieldURI FieldURI="${n}"/>`).join('')}</t:AdditionalProperties>`;
export function inboxSoap(offset: number): string {
    return envelope(
        `<m:FindItem Traversal="Shallow"><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape>${properties(fields)}</m:ItemShape><m:IndexedPageItemView MaxEntriesReturned="${MAIL_PAGE_SIZE}" Offset="${mailOffset(offset)}" BasePoint="Beginning"/><m:SortOrder><t:FieldOrder Order="Descending"><t:FieldURI FieldURI="item:DateTimeReceived"/></t:FieldOrder></m:SortOrder><m:ParentFolderIds><t:DistinguishedFolderId Id="inbox"/></m:ParentFolderIds></m:FindItem>`,
    );
}
export function messageSoap(id: string): string {
    return envelope(
        `<m:GetItem><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:BodyType>Text</t:BodyType>${properties([...fields, 'item:Body', 'message:ToRecipients', 'message:ReplyTo'])}</m:ItemShape><m:ItemIds><t:ItemId Id="${xmlText(mailId(id))}"/></m:ItemIds></m:GetItem>`,
    );
}
export function sendMailSoap(input: MailDelivery): string {
    const draft = parseMailDraft({ ...input, kind: 'new' });
    if (draft.kind !== 'new') throw new Error('Invalid message');
    const recipients = `<t:ToRecipients>${draft.to.map((a) => `<t:Mailbox><t:EmailAddress>${xmlText(a)}</t:EmailAddress></t:Mailbox>`).join('')}</t:ToRecipients>`;
    const subject = `<t:Subject>${xmlText(draft.subject)}</t:Subject>`;
    const text = xmlText(draft.body);
    const item = input.reference
        ? `<t:ReplyToItem>${subject}${recipients}<t:ReferenceItemId Id="${xmlText(mailId(input.reference.id))}" ChangeKey="${xmlText(mailId(input.reference.changeKey))}"/><t:NewBodyContent BodyType="Text">${text}</t:NewBodyContent></t:ReplyToItem>`
        : `<t:Message>${subject}<t:Body BodyType="Text">${text}</t:Body>${recipients}</t:Message>`;
    return envelope(
        `<m:CreateItem MessageDisposition="SendAndSaveCopy"><m:SavedItemFolderId><t:DistinguishedFolderId Id="sentitems"/></m:SavedItemFolderId><m:Items>${item}</m:Items></m:CreateItem>`,
    );
}

interface Node {
    name: string;
    attrs: string;
    value: string;
    children: Node[];
}
/** Small bounded tree over the existing forward-only, non-expanding XML tokenizer. */
function tree(xml: string): Node {
    if (xml.length > 4 * 1024 * 1024) throw new Error('Exchange: mail response too large');
    const root: Node = { name: '', attrs: '', value: '', children: [] };
    const stack = [root];
    let count = 0;
    for (const token of xmlTokens(xml)) {
        const top = stack.at(-1)!;
        count += 1;
        if (count > 30_000 || stack.length > 32)
            throw new Error('Exchange: mail response too complex');
        if (token.t === 'open') {
            const node = { name: token.name, attrs: token.attrs, value: '', children: [] };
            top.children.push(node);
            if (!token.selfClosing) stack.push(node);
        } else if (token.t === 'close') {
            if (stack.length < 2 || stack.pop()!.name !== token.name)
                throw new Error('Invalid Exchange XML');
        } else top.value = (top.value + token.text).slice(0, MAIL_BODY_LIMIT);
    }
    if (stack.length !== 1) throw new Error('Incomplete Exchange XML');
    return root;
}
function child(node: Node, name: string): Node | undefined {
    const found = node.children.filter((n) => n.name === name);
    if (found.length > 1) throw new Error('Ambiguous Exchange response');
    return found[0];
}
function required(node: Node, name: string): Node {
    const found = child(node, name);
    if (!found) throw new Error('Incomplete Exchange response');
    return found;
}
const value = (node: Node, name: string, max = 500) =>
    (child(node, name)?.value ?? '').slice(0, max);
function response(xml: string, operation: string): Node {
    let node = tree(xml);
    for (const part of [
        'Envelope',
        'Body',
        `${operation}Response`,
        'ResponseMessages',
        `${operation}ResponseMessage`,
    ])
        node = required(node, part);
    if (
        xmlAttr(node.attrs, 'ResponseClass') !== 'Success' ||
        value(node, 'ResponseCode') !== 'NoError'
    )
        throw new MailRejectedError(
            'Exchange отклонил почтовую операцию / Exchange rejected the mail operation',
        );
    return node;
}
function address(node?: Node): MailAddress {
    const mailbox = node && child(node, 'Mailbox');
    const email = mailbox ? value(mailbox, 'EmailAddress', 254) : '';
    return {
        name: mailbox ? value(mailbox, 'Name', 200) : '',
        address: isEmail(email) ? email : '',
    };
}
function addresses(node?: Node): MailAddress[] {
    if (!node) return [];
    return node.children
        .filter((n) => n.name === 'Mailbox')
        .slice(0, 20)
        .map((n) => address({ name: '', attrs: '', value: '', children: [n] }));
}
function summary(node: Node) {
    const id = required(node, 'ItemId');
    const received = value(node, 'DateTimeReceived', 50);
    return {
        id: mailId(xmlAttr(id.attrs, 'Id')),
        changeKey: mailId(xmlAttr(id.attrs, 'ChangeKey')),
        subject: value(node, 'Subject', 500),
        from: address(child(node, 'From')),
        received: Number.isFinite(Date.parse(received)) ? received : '',
        isRead: value(node, 'IsRead') === 'true',
        hasAttachments: value(node, 'HasAttachments') === 'true',
    };
}
export function parseInbox(xml: string, offset: number): MailPage {
    const folder = required(response(xml, 'FindItem'), 'RootFolder');
    const items = required(folder, 'Items');
    if (items.children.length > MAIL_PAGE_SIZE) throw new Error('Exchange: inbox page too large');
    const messages = items.children.filter((n) => n.name === 'Message').map(summary);
    const next = Number(xmlAttr(folder.attrs, 'IndexedPagingOffset'));
    const more = xmlAttr(folder.attrs, 'IncludesLastItemInRange');
    if (more !== 'true' && more !== 'false') throw new Error('Exchange: missing paging state');
    if (more === 'false' && (!Number.isInteger(next) || next <= offset || next > 10_000))
        throw new Error('Exchange: invalid paging state');
    return { messages, nextOffset: more === 'false' ? next : undefined };
}
export function parseMessage(xml: string, expectedId: string): MailMessage {
    const items = required(response(xml, 'GetItem'), 'Items');
    const [node] = items.children;
    if (items.children.length !== 1 || node.name !== 'Message')
        throw new Error('Exchange: expected an email message');
    const item = summary(node);
    if (item.id !== expectedId) throw new Error('Exchange: unexpected message id');
    const body = child(node, 'Body');
    if (body && (xmlAttr(body.attrs, 'BodyType') !== 'Text' || body.children.length))
        throw new Error('Exchange: expected plain text');
    return {
        ...item,
        body: body?.value ?? '',
        to: addresses(child(node, 'ToRecipients')),
        replyTo: addresses(child(node, 'ReplyTo')),
    };
}
export function verifyMailSent(xml: string): void {
    response(xml, 'CreateItem');
}
