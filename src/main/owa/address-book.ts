// Exchange calls for the address book and the signed-in profile, kept out of the large client.
import { parseOwnAddress } from './availability';
import { type HttpResponse, OwaError } from './http';
import { parseOwaJson } from './json';
import {
    type OrgHierarchy,
    orgHierarchyPayload,
    parseOrgHierarchy,
    parsePersonProfile,
    parseResolveNamesContactJson,
    type PersonProfile,
    resolveNamesContactSoap,
} from './people';

export interface PeopleTransport {
    serviceJson(action: string, payload: unknown): Promise<HttpResponse>;
    ewsResolve(soap: string): Promise<HttpResponse>;
}

/** Someone's place in the Exchange organization chart; undefined when the address book has nobody. */
export async function organizationHierarchy(
    email: string,
    transport: PeopleTransport,
): Promise<OrgHierarchy | undefined> {
    try {
        const res = await transport.serviceJson(
            'GetOrganizationHierarchyForPersona',
            orgHierarchyPayload(email),
        );
        const text = res.text();
        return text.trim() ? parseOrgHierarchy(parseOwaJson(text)) : undefined;
    } catch (e) {
        if (e instanceof OwaError && e.kind === 'server') return undefined;
        throw e;
    }
}

/** Full address book profile: title, department, office, manager; OWA JSON first, EWS SOAP after. */
export async function personProfile(
    email: string,
    transport: PeopleTransport,
): Promise<PersonProfile | undefined> {
    const payload = {
        __type: 'ResolveNamesJsonRequest:#Exchange',
        Header: {
            __type: 'JsonRequestHeaders:#Exchange',
            RequestServerVersion: 'Exchange2013',
        },
        Body: {
            __type: 'ResolveNamesRequest:#Exchange',
            UnresolvedEntry: email,
            ReturnFullContactData: true,
            SearchScope: 'ActiveDirectory',
            ContactDataShape: 'AllProperties',
        },
    };
    try {
        const res = await transport.serviceJson('ResolveNames', payload);
        const parsed = parseResolveNamesContactJson(parseOwaJson(res.text()), email);
        if (parsed) return parsed;
    } catch {
        // Fall through to EWS: an OWA JSON shape this build does not use still answers in SOAP.
    }
    const res = await transport.ewsResolve(resolveNamesContactSoap(email));
    return parsePersonProfile(res.text(), email);
}

/** The signed-in user's SMTP address from OWA's session configuration, or undefined when unknown. */
export async function ownAddress(transport: PeopleTransport): Promise<string | undefined> {
    try {
        const res = await transport.serviceJson('GetOwaUserConfiguration', {});
        return parseOwnAddress(parseOwaJson(res.text())) ?? undefined;
    } catch (e) {
        // A server-side refusal of this optional call only means "unknown"; login, network and certificate problems are reported.
        if (e instanceof OwaError && e.kind !== 'server') throw e;
        return undefined;
    }
}
