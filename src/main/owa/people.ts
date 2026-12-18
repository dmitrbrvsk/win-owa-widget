// Address book lookups beyond search: org chart and full contact profile. Pure builders/parsers.
import { isEmail, normalizeEmail } from '../../shared/email';
import { clean, oneLine } from '../../shared/text';

import { jsonObject as obj, walkJson } from './boundedJson';
import { xmlText } from './ewsMeeting';
import { xmlAttr, xmlTokens } from './xml';

export interface OrgPerson {
    name: string;
    email: string;
    title?: string;
}
export interface OrgHierarchy {
    manager?: OrgPerson;
    managementChain: OrgPerson[];
    peers: OrgPerson[];
    directReports: OrgPerson[];
    inDirectory: boolean;
}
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

const ORG_KEYS = ['Manager', 'ManagementChain', 'Peers', 'DirectReports'] as const;

export function orgHierarchyPayload(email: string): Record<string, unknown> {
    return {
        getOrganizationHierarchyForPersonaRequest: {
            __type: 'GetOrganizationHierarchyForPersonaRequest:#Exchange',
            EmailAddress: {
                __type: 'EmailAddress:#Exchange',
                EmailAddress: email,
            },
        },
    };
}

function orgPerson(dict: Record<string, unknown> | undefined): OrgPerson | undefined {
    if (!dict) return undefined;
    const nested = obj(dict.EmailAddress);
    const address =
        typeof nested?.EmailAddress === 'string'
            ? nested.EmailAddress
            : typeof dict.EmailAddress === 'string'
              ? dict.EmailAddress
              : undefined;
    if (!address || !isEmail(address.trim())) return undefined;
    const email = normalizeEmail(address);
    const name = typeof dict.DisplayName === 'string' ? oneLine(dict.DisplayName, 120) : '';
    let title: string | undefined;
    if (typeof dict.Title === 'string' && dict.Title.trim())
        title = clean(dict.Title, 120) || undefined;
    if (!title && Array.isArray(dict.TitlesArray)) {
        const first = dict.TitlesArray.find(
            (item): item is { Value: string } =>
                !!obj(item) && typeof obj(item)?.Value === 'string' && !!obj(item)!.Value,
        );
        if (first) title = clean(first.Value, 120) || undefined;
    }
    return title ? { name: name || email, email, title } : { name: name || email, email };
}

function orgPeople(value: unknown): OrgPerson[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const out: OrgPerson[] = [];
    for (const item of value.slice(0, 200)) {
        const person = orgPerson(obj(item));
        if (!person || seen.has(person.email)) continue;
        seen.add(person.email);
        out.push(person);
    }
    return out;
}

/** Reads `GetOrganizationHierarchyForPersona`: four lists at the top level or under Body. */
export function parseOrgHierarchy(json: unknown): OrgHierarchy | undefined {
    const root = obj(json);
    if (!root) return undefined;
    let scope: Record<string, unknown> | undefined;
    if (ORG_KEYS.some((key) => root[key] !== undefined)) scope = root;
    else {
        const body = obj(root.Body);
        if (body && ORG_KEYS.some((key) => body[key] !== undefined)) scope = body;
    }
    if (!scope) return undefined;
    const hierarchy: OrgHierarchy = {
        manager: orgPerson(obj(scope.Manager)),
        managementChain: orgPeople(scope.ManagementChain),
        peers: orgPeople(scope.Peers),
        directReports: orgPeople(scope.DirectReports),
        inDirectory: true,
    };
    if (
        !hierarchy.manager &&
        !hierarchy.managementChain.length &&
        !hierarchy.peers.length &&
        !hierarchy.directReports.length
    )
        return undefined;
    return hierarchy;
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

/** Reads the first `Resolution` of a ResolveNames answer whose address equals `wanted`. */
export function parsePersonProfile(xml: string, wantedEmail: string): PersonProfile | undefined {
    const wanted = normalizeEmail(wantedEmail);
    const path: string[] = [];
    let current: {
        fields: Record<string, string>;
        managerName: string;
        managerEmail: string;
        directReports: number;
    } | null = null;
    let entryKey = '';
    let text = '';

    const assign = (value: string) => {
        if (!current) return;
        const inner = path.slice(path.indexOf('Resolution') + 1).join('/');
        switch (inner) {
            case 'Mailbox/Name':
                current.fields['m.Name'] = value;
                break;
            case 'Mailbox/EmailAddress':
                current.fields['m.EmailAddress'] = value;
                break;
            case 'Mailbox/MailboxType':
                current.fields['m.MailboxType'] = value;
                break;
            case 'Contact/DisplayName':
                current.fields['c.DisplayName'] = value;
                break;
            case 'Contact/JobTitle':
                current.fields['c.JobTitle'] = value;
                break;
            case 'Contact/Department':
                current.fields['c.Department'] = value;
                break;
            case 'Contact/OfficeLocation':
                current.fields['c.OfficeLocation'] = value;
                break;
            case 'Contact/CompanyName':
                current.fields['c.CompanyName'] = value;
                break;
            case 'Contact/ManagerMailbox/Mailbox/Name':
                current.managerName = value;
                break;
            case 'Contact/ManagerMailbox/Mailbox/EmailAddress':
                current.managerEmail = value;
                break;
            default:
                if (inner.startsWith('Contact/PhysicalAddresses/Entry/')) {
                    if (entryKey === 'Business' && inner.endsWith('/City'))
                        current.fields['c.City'] = value;
                }
                break;
        }
    };

    for (const tok of xmlTokens(xml)) {
        if (tok.t === 'open') {
            if (!tok.selfClosing) path.push(tok.name);
            if (tok.name === 'Resolution') {
                current = { fields: {}, managerName: '', managerEmail: '', directReports: 0 };
            } else if (current && tok.name === 'Entry') {
                entryKey = xmlAttr(tok.attrs, 'Key') ?? '';
            } else if (current && tok.name === 'Mailbox' && path.at(-2) === 'DirectReports') {
                current.directReports += 1;
            }
            text = '';
        } else if (tok.t === 'text') {
            text += tok.text;
        } else {
            if (current && path.at(-1) === tok.name) {
                const value = text.trim();
                if (value) assign(value);
            }
            if (tok.name === 'Resolution' && current) {
                const email = current.fields['m.EmailAddress'] ?? '';
                const snapshot = current;
                current = null;
                if (email && isEmail(email) && normalizeEmail(email) === wanted)
                    return buildProfile(
                        snapshot.fields,
                        snapshot.managerName,
                        snapshot.managerEmail,
                        snapshot.directReports,
                    );
            }
            if (tok.name === 'Entry') entryKey = '';
            if (path.at(-1) === tok.name) path.pop();
            text = '';
        }
    }
    return undefined;
}

function buildProfile(
    fields: Record<string, string>,
    managerName: string,
    managerEmail: string,
    directReports: number,
): PersonProfile {
    const email = normalizeEmail(fields['m.EmailAddress'] ?? '');
    const mailboxType = fields['m.MailboxType'] ?? '';
    const name = oneLine(fields['c.DisplayName'] ?? fields['m.Name'] ?? '', 120) || email;
    const optional = (key: string, max = 160) => (fields[key] ? clean(fields[key], max) : undefined);
    const profile: PersonProfile = {
        name,
        email,
        inDirectory: true,
        isDistributionList: mailboxType.toUpperCase().endsWith('DL'),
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
    if (managerEmail && isEmail(managerEmail))
        profile.manager = {
            name: managerName ? oneLine(managerName, 120) : normalizeEmail(managerEmail),
            email: normalizeEmail(managerEmail),
        };
    profile.directReportsCount = directReports;
    return profile;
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
        if (!mailbox || !contact) {
            const set = obj(value.ResolutionSet);
            const list = Array.isArray(set?.Resolutions)
                ? set.Resolutions
                : Array.isArray(set?.Resolution)
                  ? set.Resolution
                  : undefined;
            if (list) {
                for (const item of list) {
                    const entry = obj(item);
                    if (!entry) continue;
                    const box = obj(entry.Mailbox);
                    const con = obj(entry.Contact);
                    const email = box && typeof box.EmailAddress === 'string' ? box.EmailAddress : '';
                    if (email && normalizeEmail(email) !== wanted) continue;
                    if (email && isEmail(email)) {
                        result = buildProfile(
                            jsonFields(box ?? {}, con ?? {}),
                            stringOf(obj(obj(con?.ManagerMailbox)?.Mailbox)?.Name ?? obj(con?.ManagerMailbox)?.Name),
                            stringOf(obj(obj(con?.ManagerMailbox)?.Mailbox)?.EmailAddress ?? obj(con?.ManagerMailbox)?.EmailAddress),
                            countReports(con?.DirectReports),
                        );
                        if (result) return false;
                    }
                }
            }
            return undefined;
        }
        const email = typeof mailbox.EmailAddress === 'string' ? mailbox.EmailAddress : '';
        if (!email || normalizeEmail(email) !== wanted) return undefined;
        result = buildProfile(
            jsonFields(mailbox, contact),
            stringOf(obj(obj(contact.ManagerMailbox)?.Mailbox)?.Name ?? obj(contact.ManagerMailbox)?.Name),
            stringOf(obj(obj(contact.ManagerMailbox)?.Mailbox)?.EmailAddress ?? obj(contact.ManagerMailbox)?.EmailAddress),
            countReports(contact.DirectReports),
        );
        return false;
    });
    return result;
}

function stringOf(value: unknown): string {
    return typeof value === 'string' ? value : '';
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
    for (const key of [
        'DisplayName',
        'JobTitle',
        'Department',
        'OfficeLocation',
        'CompanyName',
    ])
        if (typeof contact[key] === 'string') out[`c.${key}`] = contact[key];
    const addresses = contact.PhysicalAddresses;
    const list = Array.isArray(addresses)
        ? addresses
        : obj(addresses)
          ? Object.entries(addresses as Record<string, unknown>)
          : [];
    for (const item of list) {
        const entry = obj(item);
        if (!entry) continue;
        const key = typeof entry.Key === 'string' ? entry.Key : '';
        if (key === 'Business' && typeof entry.City === 'string') out['c.City'] = entry.City;
    }
    return out;
}
