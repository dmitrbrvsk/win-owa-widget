// EWS SOAP for sending mail: a new message, reply, reply-all or forward, sent and saved to Sent Items.
import { type OutgoingMail } from '../../shared/mail-fields';

import { OwaError } from './errors';
import { escapeXml, soapEnvelope } from './payloads';
import { xmlAttr, xmlTokens } from './xml';

/** Plain text as an HTML message body; nothing typed is interpreted as markup. */
export function plainTextToHtml(text: string): string {
    const escaped = escapeXml(text).replaceAll('\r\n', '\n').replaceAll('\n', '<br>');
    return `<html><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"></head><body><div>${escaped}</div></body></html>`;
}

function recipientsXml(element: string, addresses: readonly string[]): string {
    if (!addresses.length) return '';
    const boxes = addresses
        .map((a) => `<t:Mailbox><t:EmailAddress>${escapeXml(a)}</t:EmailAddress></t:Mailbox>`)
        .join('');
    return `<t:${element}>${boxes}</t:${element}>`;
}

const REPLY_ELEMENT: Record<OutgoingMail['kind'], string> = {
    new: 'Message',
    reply: 'ReplyToItem',
    reply_all: 'ReplyAllToItem',
    forward: 'ForwardItem',
};

export function createMessageSoap(outgoing: OutgoingMail): string {
    const plain = outgoing.bodyType === 'Text';
    const bodyType = plain ? 'Text' : 'HTML';
    const body = plain ? escapeXml(outgoing.body) : `<![CDATA[${plainTextToHtml(outgoing.body)}]]>`;
    const subject = outgoing.subject.trim();
    const subjectXml = subject ? `<t:Subject>${escapeXml(subject)}</t:Subject>` : '';
    const people =
        recipientsXml('ToRecipients', outgoing.to) +
        recipientsXml('CcRecipients', outgoing.cc) +
        recipientsXml('BccRecipients', outgoing.bcc ?? []);
    const ref = outgoing.reference;
    let item: string;
    if (outgoing.kind === 'new') {
        item = `<t:Message>${subjectXml}<t:Body BodyType="${bodyType}">${body}</t:Body>${people}</t:Message>`;
    } else {
        if (!ref?.id) throw new Error('Missing original message');
        const element = REPLY_ELEMENT[outgoing.kind];
        const changeKey = ref.changeKey ? ` ChangeKey="${escapeXml(ref.changeKey)}"` : '';
        const comment = outgoing.body.trim()
            ? `<t:NewBodyContent BodyType="${bodyType}">${body}</t:NewBodyContent>`
            : '';
        item = `<t:${element}>${subjectXml}${people}<t:ReferenceItemId Id="${escapeXml(ref.id)}"${changeKey}/>${comment}</t:${element}>`;
    }
    return soapEnvelope(
        `<m:CreateItem MessageDisposition="SendAndSaveCopy">
      <m:SavedItemFolderId><t:DistinguishedFolderId Id="sentitems"/></m:SavedItemFolderId>
      <m:Items>${item}</m:Items>
    </m:CreateItem>`,
        '',
        plain ? 'Exchange2010_SP2' : 'Exchange2013_SP1',
    );
}

export class MailSendRejected extends OwaError {}
function isSendResult(stack: string[], name: string) {
    return (
        name === 'CreateItemResponseMessage' &&
        (!stack.length || stack.join('/') === 'Envelope/Body/CreateItemResponse/ResponseMessages')
    );
}

function invalidChild(stack: string[], name: string, selfClosing: boolean) {
    return (
        (selfClosing && !stack.length) ||
        stack.length > 32 ||
        name === 'Fault' ||
        stack.at(-1) === 'ResponseCode'
    );
}

// Accept the complete SOAP response or an isolated response message. An unrelated
// operation, a second result or an incomplete envelope cannot confirm delivery.
export function sendResult(xml: string): 'confirmed' | 'rejected' | 'unknown' {
    const stack: string[] = [];
    let responseClass: string | undefined;
    let code: string | undefined;
    let complete = false;
    for (const token of xmlTokens(xml)) {
        const parent = stack.at(-1);
        if (token.t === 'text') {
            if (parent === 'ResponseCode') code += token.text;
            if (!parent && token.text.trim()) return 'unknown';
        } else if (token.t === 'close') {
            if (stack.pop() !== token.name) return 'unknown';
            if (!stack.length) complete = true;
        } else {
            if (complete || invalidChild(stack, token.name, token.selfClosing)) return 'unknown';
            if (token.name.endsWith('ResponseMessage')) {
                if (responseClass !== undefined || !isSendResult(stack, token.name))
                    return 'unknown';
                responseClass = xmlAttr(token.attrs, 'ResponseClass') ?? '';
            }
            if (token.name === 'ResponseCode') {
                if (parent !== 'CreateItemResponseMessage' || code !== undefined) return 'unknown';
                code = '';
            }
            if (!token.selfClosing) stack.push(token.name);
        }
    }
    // A code is accepted only as a direct child of the validated response message.
    return complete ? classify(responseClass, code) : 'unknown';
}

function classify(
    responseClass: string | undefined,
    code: string | undefined,
): 'confirmed' | 'rejected' | 'unknown' {
    if (!code) return 'unknown';
    if (responseClass === 'Error' && /^Error[A-Za-z0-9]+$/.test(code.trim())) return 'rejected';
    return responseClass === 'Success' && code.trim() === 'NoError' ? 'confirmed' : 'unknown';
}
