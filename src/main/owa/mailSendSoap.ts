// EWS SOAP for sending mail: a new message, reply, reply-all or forward, sent and saved to Sent Items.
import { OwaError } from './errors';
import { type MailItemRef } from './mailTypes';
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

export interface OutgoingMail {
    kind: 'new' | 'reply' | 'reply_all' | 'forward';
    reference?: MailItemRef;
    to: string[];
    cc: string[];
    subject: string;
    body: string;
}

export function createMessageSoap(
    outgoing: OutgoingMail,
    disposition: 'send' | 'draft' = 'send',
): string {
    const html = plainTextToHtml(outgoing.body).replaceAll(']]>', ']] >');
    const subject = outgoing.subject.trim();
    const subjectXml = subject ? `<t:Subject>${escapeXml(subject)}</t:Subject>` : '';
    const people =
        recipientsXml('ToRecipients', outgoing.to) + recipientsXml('CcRecipients', outgoing.cc);
    const ref = outgoing.reference;
    let item: string;
    if (outgoing.kind === 'new' || !ref) {
        item = `<t:Message>${subjectXml}<t:Body BodyType="HTML"><![CDATA[${html}]]></t:Body>${people}</t:Message>`;
    } else {
        const element = REPLY_ELEMENT[outgoing.kind];
        const changeKey = ref.changeKey ? ` ChangeKey="${escapeXml(ref.changeKey)}"` : '';
        item = `<t:${element}>${subjectXml}${people}<t:ReferenceItemId Id="${escapeXml(ref.id)}"${changeKey}/><t:NewBodyContent BodyType="HTML"><![CDATA[${html}]]></t:NewBodyContent></t:${element}>`;
    }
    return soapEnvelope(`<m:CreateItem MessageDisposition="${disposition === 'draft' ? 'SaveOnly' : 'SendAndSaveCopy'}">
      <m:SavedItemFolderId><t:DistinguishedFolderId Id="${disposition === 'draft' ? 'drafts' : 'sentitems'}"/></m:SavedItemFolderId>
      <m:Items>${item}</m:Items>
    </m:CreateItem>`);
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
