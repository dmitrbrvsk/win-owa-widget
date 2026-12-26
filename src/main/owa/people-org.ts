import { isEmail, normalizeEmail } from '../../shared/email';
import { clean, oneLine } from '../../shared/text';

import { jsonObject as obj } from './bounded-json';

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

function addressIn(dict: Record<string, unknown>): string | undefined {
    const nested = obj(dict.EmailAddress);
    if (nested && typeof nested.EmailAddress === 'string') return nested.EmailAddress;
    if (typeof dict.EmailAddress === 'string') return dict.EmailAddress;
    return undefined;
}

function titleIn(dict: Record<string, unknown>): string | undefined {
    if (typeof dict.Title === 'string' && dict.Title.trim()) return clean(dict.Title, 120);
    if (!Array.isArray(dict.TitlesArray)) return undefined;
    for (const item of dict.TitlesArray) {
        const value = obj(item)?.Value;
        if (typeof value === 'string' && value.trim()) return clean(value, 120);
    }
    return undefined;
}

function orgPerson(dict: Record<string, unknown> | undefined): OrgPerson | undefined {
    if (!dict) return undefined;
    const address = addressIn(dict);
    if (!address || !isEmail(address.trim())) return undefined;
    const email = normalizeEmail(address);
    const name = typeof dict.DisplayName === 'string' ? oneLine(dict.DisplayName, 120) : '';
    const title = titleIn(dict);
    const person: OrgPerson = { name: name || email, email };
    if (title) person.title = title;
    return person;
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
