// EWS SOAP for sending mail: a new message, reply, reply-all or forward, sent and saved to Sent Items.
import { type MailItemRef } from './mailTypes';

const SOAP_NS =
    'xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"';

export const SEND_ITEM_ACTION =
    '"http://schemas.microsoft.com/exchange/services/2006/messages/SendItem"';

export function escapeXml(s: string): string {
    return s
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&apos;');
}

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

export function createMessageSoap(outgoing: OutgoingMail): string {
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
    return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ${SOAP_NS}>
  <soap:Header><t:RequestServerVersion Version="Exchange2013_SP1"/></soap:Header>
  <soap:Body>
    <m:CreateItem MessageDisposition="SendAndSaveCopy">
      <m:SavedItemFolderId><t:DistinguishedFolderId Id="sentitems"/></m:SavedItemFolderId>
      <m:Items>${item}</m:Items>
    </m:CreateItem>
  </soap:Body>
</soap:Envelope>`;
}
