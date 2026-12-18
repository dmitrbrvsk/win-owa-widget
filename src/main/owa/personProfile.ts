import { isEmail, normalizeEmail } from '../../shared/email';
import { clean, oneLine } from '../../shared/text';

import { jsonObject as obj, walkJson } from './boundedJson';
import { xmlText } from './ewsMeeting';
import { type OrgPerson } from './peopleOrg';
import { xmlAttr, xmlTokens } from './xml';

export interface PersonProfile {
    name: string;
    email: string;
    title?: string;
    department?: string;
    office?: string;
    city?: string;
    company?: string;
    manager?: OrgPerson;
    directReportsCount?: number;
    isDistributionList?: boolean;
    inDirectory: boolean;
}

/** EWS `ResolveNames` with the full contact from the address book (title, department, manager). */
export function resolveNamesContactSoap(email: string): string {
    return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">
  <soap:Header>
    <t:RequestServerVersion Version="Exchange2013_SP1"/>
  </soap:Header>
  <soap:Body>
    <m:ResolveNames ReturnFullContactData="true" SearchScope="ActiveDirectory" ContactDataShape="AllProperties">
      <m:UnresolvedEntry>${xmlText(email)}</m:UnresolvedEntry>
    </m:ResolveNames>
  </soap:Body>
</soap:Envelope>`;
}

const XML_FIELD_KEYS: Record<string, string> = {
    'Mailbox/Name': 'm.Name',
    'Mailbox/EmailAddress': 'm.EmailAddress',
    'Mailbox/MailboxType': 'm.MailboxType',
    'Contact/DisplayName': 'c.DisplayName',
    'Contact/JobTitle': 'c.JobTitle',
    'Contact/Department': 'c.Department',
    'Contact/OfficeLocation': 'c.OfficeLocation',
    'Contact/CompanyName': 'c.CompanyName',
    'Contact/ManagerMailbox/Mailbox/Name': 'managerName',
    'Contact/ManagerMailbox/Mailbox/EmailAddress': 'managerEmail',
};

interface XmlResolution {
    fields: Record<string, string>;
    managerName: string;
    managerEmail: string;
    directReports: number;
    entryKey: string;
}

function xmlAssign(res: XmlResolution, path: readonly string[], value: string) {
    const inner = path.slice(path.indexOf('Resolution') + 1).join('/');
    if (inner === 'Contact/PhysicalAddresses/Entry/City') {
        if (res.entryKey === 'Business') res.fields['c.City'] = value;
        return;
    }
    const key = XML_FIELD_KEYS[inner];
    if (!key) return;
    if (key === 'managerName') res.managerName = value;
    else if (key === 'managerEmail') res.managerEmail = value;
    else res.fields[key] = value;
}

function xmlOpen(res: XmlResolution, name: string, attrs: string, path: readonly string[]) {
    if (name === 'Entry') res.entryKey = xmlAttr(attrs, 'Key') ?? '';
    else if (name === 'Mailbox' && path.at(-1) === 'DirectReports') res.directReports += 1;
}

/** Reads the first `Resolution` of a ResolveNames answer whose address equals `wanted`. */
export function parsePersonProfile(xml: string, wantedEmail: string): PersonProfile | undefined {
    const wanted = normalizeEmail(wantedEmail);
    const path: string[] = [];
    let current: XmlResolution | null = null;
    let text = '';
    for (const tok of xmlTokens(xml)) {
        if (tok.t === 'text') {
            text += tok.text;
            continue;
        }
        if (tok.t === 'open') {
            if (current) xmlOpen(current, tok.name, tok.attrs, path);
            if (!tok.selfClosing) path.push(tok.name);
            if (tok.name === 'Resolution')
                current = {
                    fields: {},
                    managerName: '',
                    managerEmail: '',
                    directReports: 0,
                    entryKey: '',
                };
            text = '';
            continue;
        }
        const value = text.trim();
        if (current && value && path.at(-1) === tok.name) xmlAssign(current, path, value);
        if (path.at(-1) === tok.name) path.pop();
        if (tok.name === 'Entry' && current) current.entryKey = '';
        if (tok.name === 'Resolution' && current) {
            const snapshot = current;
            current = null;
            const email = snapshot.fields['m.EmailAddress'] ?? '';
            if (email && isEmail(email) && normalizeEmail(email) === wanted)
                return buildProfile(snapshot);
        }
        text = '';
    }
    return undefined;
}

function buildProfile(res: XmlResolution): PersonProfile {
    const { fields } = res;
    const email = normalizeEmail(fields['m.EmailAddress'] ?? '');
    const mailboxType = fields['m.MailboxType'] ?? '';
    const optional = (key: string, max = 160) =>
        fields[key] ? clean(fields[key], max) : undefined;
    const profile: PersonProfile = {
        name: oneLine(fields['c.DisplayName'] ?? fields['m.Name'] ?? '', 120) || email,
        email,
        inDirectory: true,
        isDistributionList: mailboxType.toUpperCase().endsWith('DL'),
        directReportsCount: res.directReports,
    };
    const title = optional('c.JobTitle');
    const department = optional('c.Department');
    const office = optional('c.OfficeLocation');
    const city = optional('c.City');
    const company = optional('c.CompanyName');
    if (title) profile.title = title;
    if (department) profile.department = department;
    if (office) profile.office = office;
    if (city) profile.city = city;
    if (company) profile.company = company;
    if (res.managerEmail && isEmail(res.managerEmail))
        profile.manager = {
            name: res.managerName
                ? oneLine(res.managerName, 120)
                : normalizeEmail(res.managerEmail),
            email: normalizeEmail(res.managerEmail),
        };
    return profile;
}

function optionalString(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function nestedString(value: unknown, key: string): string {
    const first = obj(value);
    if (!first) return '';
    return optionalString(first[key] ?? obj(first.Mailbox)?.[key]);
}

function countReports(value: unknown): number {
    if (Array.isArray(value)) return value.length;
    const box = obj(value);
    return Array.isArray(box?.Mailbox) ? box.Mailbox.length : 0;
}

function jsonFields(
    mailbox: Record<string, unknown>,
    contact: Record<string, unknown>,
): Record<string, string> {
    const out: Record<string, string> = {};
    for (const key of ['EmailAddress', 'Name', 'MailboxType'])
        if (typeof mailbox[key] === 'string') out[`m.${key}`] = mailbox[key];
    for (const key of ['DisplayName', 'JobTitle', 'Department', 'OfficeLocation', 'CompanyName'])
        if (typeof contact[key] === 'string') out[`c.${key}`] = contact[key];
    addJsonCity(contact.PhysicalAddresses, out);
    return out;
}

function entriesOf(value: unknown): unknown[] {
    if (Array.isArray(value)) return value;
    const record = obj(value);
    return record ? Object.entries(record) : [];
}

function addJsonCity(value: unknown, out: Record<string, string>) {
    for (const item of entriesOf(value)) {
        const entry = obj(item);
        if (entry?.Key === 'Business' && typeof entry.City === 'string') out['c.City'] = entry.City;
    }
}

function resolutionList(set: Record<string, unknown> | undefined): unknown[] {
    if (!set) return [];
    if (Array.isArray(set.Resolutions)) return set.Resolutions;
    return Array.isArray(set.Resolution) ? set.Resolution : [];
}

function profileFromJson(mailbox: Record<string, unknown>, contact: Record<string, unknown>) {
    return buildProfile({
        fields: jsonFields(mailbox, contact),
        managerName: nestedString(contact.ManagerMailbox, 'Name'),
        managerEmail: nestedString(contact.ManagerMailbox, 'EmailAddress'),
        directReports: countReports(contact.DirectReports),
        entryKey: '',
    });
}

/** Reads OWA JSON ResolveNames answers: EWS attributes become plain fields. */
export function parseResolveNamesContactJson(
    json: unknown,
    wantedEmail: string,
): PersonProfile | undefined {
    const wanted = normalizeEmail(wantedEmail);
    let result: PersonProfile | undefined;
    walkJson(json, (value) => {
        if (result) return false;
        const mailbox = obj(value.Mailbox);
        const contact = obj(value.Contact);
        if (mailbox && contact) {
            const email = optionalString(mailbox.EmailAddress);
            if (isEmail(email) && normalizeEmail(email) === wanted)
                result = profileFromJson(mailbox, contact);
            return result ? false : undefined;
        }
        const set = obj(value.ResolutionSet);
        const list = resolutionList(set);
        for (const item of list) {
            const entry = obj(item);
            const box = obj(entry?.Mailbox);
            const con = obj(entry?.Contact);
            if (!box || !con) continue;
            const email = optionalString(box.EmailAddress);
            if (isEmail(email) && normalizeEmail(email) === wanted)
                result = profileFromJson(box, con);
        }
        return result ? false : undefined;
    });
    return result;
}
