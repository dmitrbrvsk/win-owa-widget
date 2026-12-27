import { type AutoReply } from '../../shared/auto-reply';
import { isEmail } from '../../shared/email';
import { htmlToText } from '../../shared/html-text';
import { type validateReply } from '../../shared/vacation';

import { soapInstant, xmlText } from './ews-fields';
import { ewsHead } from './ews-responses';
import { type OwaTransport } from './owa-transport';
import { soapEnvelope } from './payloads';
import { MAX_TOKENS, xmlTokens } from './xml';

type Reply = ReturnType<typeof validateReply>;
type Ews = Pick<OwaTransport, 'ews'>;

const SETTINGS = 'Envelope/Body/GetUserOofSettingsResponse/OofSettings/';
const FIELDS = new Set([
    'OofState',
    'ExternalAudience',
    'Duration/StartTime',
    'Duration/EndTime',
    'InternalReply/Message',
    'ExternalReply/Message',
]);
const STATES = { Disabled: 'off', Enabled: 'on', Scheduled: 'scheduled' } as const;
const AUDIENCES = new Set(['None', 'Known', 'All']);
/** More than anyone reads in a dialog. */
const SHOWN_CHARS = 2000;

const unconfirmed = () =>
    new Error('Exchange не подтвердил автоответ / Check automatic replies in OWA');

/**
 * The settings by field, or nothing when the answer is not one whole set of them. Texts are read in
 * full: what is read here may be written back.
 */
function settingsFields(xml: string) {
    const stack: string[] = [];
    const values = new Map<string, string>();
    const field = () => {
        const path = stack.join('/');
        const name = path.startsWith(SETTINGS) ? path.slice(SETTINGS.length) : '';
        return FIELDS.has(name) ? name : undefined;
    };
    for (const t of xmlTokens(xml, MAX_TOKENS, xml.length)) {
        if (t.t === 'open') {
            stack.push(t.name);
            const name = field();
            if (name && values.has(name)) return;
            if (name) values.set(name, '');
            if (t.selfClosing) stack.pop();
            if (stack.length > 32) return;
        } else if (t.t === 'close') {
            if (stack.pop() !== t.name) return;
        } else {
            const name = field();
            if (name) values.set(name, values.get(name)! + t.text);
        }
    }
    return stack.length ? undefined : values;
}

function readSettings(xml: string) {
    const values = settingsFields(xml);
    const value = (name: string) => values?.get(name) ?? '';
    const state = value('OofState').trim();
    if (!Object.hasOwn(STATES, state)) throw unconfirmed();
    return {
        state: state as keyof typeof STATES,
        audience: value('ExternalAudience').trim(),
        start: value('Duration/StartTime').trim(),
        end: value('Duration/EndTime').trim(),
        internal: value('InternalReply/Message'),
        external: value('ExternalReply/Message'),
    };
}

/** Reads or writes the settings of one mailbox; only an explicit success counts. */
function oofRequest(transport: Ews, address: string, check: () => void) {
    if (!isEmail(address)) throw new Error('Unknown mailbox');
    const mailbox = `<t:Mailbox><t:Address>${xmlText(address)}</t:Address></t:Mailbox>`;
    return async (operation: 'GetUserOofSettings' | 'SetUserOofSettings', settings = '') => {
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
            throw unconfirmed();
        return xml;
    };
}

export async function scheduleReply(
    transport: Ews,
    address: string,
    reply: Reply,
    check: () => void,
) {
    const request = oofRequest(transport, address, check);
    if (readSettings(await request('GetUserOofSettings')).state !== 'Disabled')
        throw new Error(
            'Проверьте существующий автоответ в OWA / Check existing automatic replies in OWA',
        );
    const { start, end, message } = reply;
    await request(
        'SetUserOofSettings',
        `<t:UserOofSettings><t:OofState>Scheduled</t:OofState><t:ExternalAudience>None</t:ExternalAudience><t:Duration><t:StartTime>${soapInstant(start)}</t:StartTime><t:EndTime>${soapInstant(end)}</t:EndTime></t:Duration><t:InternalReply><t:Message>${xmlText(message)}</t:Message></t:InternalReply></t:UserOofSettings>`,
    );
}

export async function readAutoReply(transport: Ews, address: string): Promise<AutoReply> {
    const request = oofRequest(transport, address, () => {});
    const settings = readSettings(await request('GetUserOofSettings'));
    // Exchange may keep a period that is over as "Scheduled": nothing is being answered then.
    const over = settings.state === 'Scheduled' && Date.parse(settings.end) <= Date.now();
    const state = over ? 'off' : STATES[settings.state];
    return {
        state,
        ...(state === 'scheduled' && { start: settings.start, end: settings.end }),
        message: htmlToText(settings.internal).slice(0, SHOWN_CHARS),
        external: settings.audience !== 'None',
    };
}

/** Turns the reply off; the texts, the period and the audience are written back as they were. */
export async function disableAutoReply(transport: Ews, address: string, check: () => void) {
    const request = oofRequest(transport, address, check);
    const settings = readSettings(await request('GetUserOofSettings'));
    if (settings.state === 'Disabled') return;
    const { audience, start, end } = settings;
    if (!AUDIENCES.has(audience)) throw unconfirmed();
    const duration =
        start && end
            ? `<t:Duration><t:StartTime>${xmlText(start)}</t:StartTime><t:EndTime>${xmlText(end)}</t:EndTime></t:Duration>`
            : '';
    const text = (name: string, message: string) =>
        `<t:${name}><t:Message>${xmlText(message)}</t:Message></t:${name}>`;
    await request(
        'SetUserOofSettings',
        `<t:UserOofSettings><t:OofState>Disabled</t:OofState><t:ExternalAudience>${audience}</t:ExternalAudience>${duration}${text('InternalReply', settings.internal)}${text('ExternalReply', settings.external)}</t:UserOofSettings>`,
    );
}
