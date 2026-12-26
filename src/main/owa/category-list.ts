import { type CalendarEvent } from '../../shared/types';

import { walkJson } from './bounded-json';
import { ewsHead } from './ews-responses';
import { parseOwaJson } from './json';
import { type OwaTransport } from './owa-transport';
import { header, soapEnvelope } from './payloads';
import { xmlAttr, xmlTokens } from './xml';

const MAX_ENCODED_LIST = 1_000_000;

/** `undefined`: this server has no such action. Throws when the list could not be read this time. */
function readColors(json: unknown) {
    let encoded: string | undefined;
    let failure = '';
    walkJson(json, (obj) => {
        if (typeof obj.ResponseCode === 'string' && obj.ResponseCode !== 'NoError')
            failure ||= obj.ResponseCode;
        if (typeof obj.XmlData === 'string') {
            encoded = obj.XmlData;
            return false;
        }
        return true;
    });
    if (failure === 'ErrorInvalidRequest' || failure === 'ErrorInvalidOperation') return;
    // A mailbox that never had custom categories has no list at all.
    if (failure && failure !== 'ErrorItemNotFound')
        throw new Error('Category list is temporarily unavailable');
    return decodeColors(encoded ?? '');
}
function decodeColors(encoded: string) {
    const map = new Map<string, number>();
    if (!encoded || encoded.length > MAX_ENCODED_LIST) return map;
    const bytes = Buffer.from(encoded, 'base64');
    const xml = bytes.toString(bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8');
    for (const node of xmlTokens(xml)) {
        if (node.t !== 'open' || node.name !== 'category') continue;
        const name = xmlAttr(node.attrs, 'name')?.trim().toLowerCase();
        const value = xmlAttr(node.attrs, 'color');
        if (name && value && /^(?:[0-9]|1[0-9]|2[0-4])$/.test(value)) map.set(name, Number(value));
    }
    return map;
}

// Some on-premises versions expose the calendar configuration only on EWS.
async function ewsColors(transport: OwaTransport, signal: AbortSignal) {
    const res = await transport.send({
        method: 'POST',
        url: transport.url('/EWS/Exchange.asmx'),
        headers: {
            'Content-Type': 'text/xml; charset=utf-8',
            SOAPAction:
                '"http://schemas.microsoft.com/exchange/services/2006/messages/GetUserConfiguration"',
        },
        body: soapEnvelope(
            '<m:GetUserConfiguration><m:UserConfigurationName Name="CategoryList"><t:DistinguishedFolderId Id="calendar"/></m:UserConfigurationName><m:UserConfigurationProperties>XmlData</m:UserConfigurationProperties></m:GetUserConfiguration>',
        ),
        timeoutMs: 3500,
        signal,
    });
    if (res.status !== 200) return;
    const xml = res.text();
    const head = ewsHead(xml);
    if (head.code !== 'NoError' || head.responseClass !== 'Success') return;
    let data = false;
    for (const node of xmlTokens(xml, undefined, MAX_ENCODED_LIST + 1)) {
        if (node.t === 'open') data = node.name === 'XmlData' && !node.selfClosing;
        else if (data && node.t === 'text') return decodeColors(node.text);
        else data = false;
    }
}

/** One list per OWA session. Only request it when a loaded meeting uses a category. */
export class CategoryList {
    private colors = new Map<string, number>();
    private expires = 0;
    async apply(
        events: CalendarEvent[],
        transport: OwaTransport,
        zone: string,
        signal: AbortSignal,
    ) {
        if (events.every((event) => !event.categories.length)) return events;
        if (Date.now() >= this.expires) {
            this.expires = Date.now() + 60_000;
            const action = 'GetUserConfiguration';
            const payload = {
                __type: 'GetUserConfigurationJsonRequest:#Exchange',
                Header: header('Exchange2013', zone),
                Body: {
                    __type: 'GetUserConfigurationRequest:#Exchange',
                    UserConfigurationName: {
                        __type: 'UserConfigurationNameType:#Exchange',
                        Name: 'CategoryList',
                        BaseFolderId: { __type: 'DistinguishedFolderId:#Exchange', Id: 'calendar' },
                    },
                    UserConfigurationProperties: 'XmlData',
                },
            };
            try {
                const deadline = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
                const result = await transport.service(action, payload, 'body', {
                    signal: deadline,
                });
                let colors: Map<string, number> | undefined;
                if (result.status === 200) colors = readColors(parseOwaJson(result.text()));
                if (!colors && [200, 400, 404, 405, 501].includes(result.status))
                    colors = await ewsColors(transport, deadline);
                if (colors) {
                    this.colors = colors;
                    this.expires = Date.now() + 15 * 60_000;
                }
            } catch {
                // Category metadata must not turn a successful calendar sync into an outage.
                transport.assertActive(signal);
            }
        }
        for (const event of events) {
            const presets = event.categories.map(
                (name) => this.colors.get(name.toLowerCase()) ?? -1,
            );
            if (presets.some((color) => color >= 0)) event.categoryPresets = presets;
        }
        return events;
    }
}
