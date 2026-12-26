import { isEmail } from '../../shared/email';
import { type validateReply } from '../../shared/vacation';

import { soapInstant, xmlText } from './ews-fields';
import { ewsHead } from './ews-responses';
import { type OwaTransport } from './owa-transport';
import { soapEnvelope } from './payloads';
import { xmlTokens } from './xml';

type Reply = ReturnType<typeof validateReply>;

function disabled(xml: string) {
    const stack: string[] = [];
    const field = 'Envelope/Body/GetUserOofSettingsResponse/OofSettings/OofState';
    let value = '';
    let count = 0;
    for (const t of xmlTokens(xml)) {
        if (t.t === 'open') {
            if (!t.selfClosing) stack.push(t.name);
            if (stack.length > 32) return false;
            if (stack.join('/') === field) count += 1;
        } else if (t.t === 'close') {
            if (stack.pop() !== t.name) return false;
        } else if (stack.join('/') === field) value += t.text;
    }
    return stack.length === 0 && count === 1 && value.trim() === 'Disabled';
}

export async function scheduleReply(
    transport: Pick<OwaTransport, 'ews'>,
    address: string,
    reply: Reply,
    check: () => void,
) {
    if (!isEmail(address)) throw new Error('Unknown mailbox');
    const mailbox = `<t:Mailbox><t:Address>${xmlText(address)}</t:Address></t:Mailbox>`;
    async function request(operation: 'GetUserOofSettings' | 'SetUserOofSettings', settings = '') {
        check();
        const body = soapEnvelope(
            `<m:${operation}Request>${mailbox}${settings}</m:${operation}Request>`,
            '',
            'Exchange2010_SP2',
        );
        const action = `"http://schemas.microsoft.com/exchange/services/2006/messages/${operation}"`;
        const xml = (
            await transport.ews(body, action, operation, 30_000, settings ? { check } : false)
        ).text();
        const response = ewsHead(xml);
        if (
            response.fault ||
            response.code !== 'NoError' ||
            response.responseClass !== 'Success' ||
            !xml.includes(`${operation}Response>`)
        )
            throw new Error('Exchange не подтвердил автоответ / Check automatic replies in OWA');
        return xml;
    }
    if (!disabled(await request('GetUserOofSettings')))
        throw new Error(
            'Проверьте существующий автоответ в OWA / Check existing automatic replies in OWA',
        );
    const { start, end, message } = reply;
    await request(
        'SetUserOofSettings',
        `<t:UserOofSettings><t:OofState>Scheduled</t:OofState><t:ExternalAudience>None</t:ExternalAudience><t:Duration><t:StartTime>${soapInstant(start)}</t:StartTime><t:EndTime>${soapInstant(end)}</t:EndTime></t:Duration><t:InternalReply><t:Message>${xmlText(message)}</t:Message></t:InternalReply></t:UserOofSettings>`,
    );
}
