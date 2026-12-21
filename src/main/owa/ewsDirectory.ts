import { emailKey, isEmail } from '../../shared/email';
import { oneLine } from '../../shared/text';
import { type PersonSuggestion } from '../../shared/types';

import { SOAP_NS, xmlText } from './ewsFields';
import { ewsHead } from './ewsResponses';
import { xmlTokens } from './xml';

// ---------- ResolveNames ----------

/**
 * EWS `ResolveNames` for the recipients field: matches the typed text against the directory (name,
 * alias, address). `ReturnFullContactData="false"`: only the mailbox is needed.
 */
export function resolveNamesSoap(query: string): string {
    return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ${SOAP_NS}>
  <soap:Header>
    <t:RequestServerVersion Version="Exchange2013_SP1"/>
  </soap:Header>
  <soap:Body>
    <m:ResolveNames ReturnFullContactData="false" SearchScope="ActiveDirectory">
      <m:UnresolvedEntry>${xmlText(query)}</m:UnresolvedEntry>
    </m:ResolveNames>
  </soap:Body>
</soap:Envelope>`;
}

export interface ResolveResult {
    people: PersonSuggestion[];
    code?: string;
}

const MAX_NAME = 100;

/**
 * Reads the mailboxes of a ResolveNames answer: `Name`, `EmailAddress`, `RoutingType` of each
 * `Mailbox`. Names are cleaned to one short line; an entry without a valid SMTP address is dropped
 * (a legacy X.500 address cannot be put into an invitation); repeats go; at most `max` are kept.
 * Exchange answers "several matches" with the class Warning and code ErrorNameResolutionMultipleResults:
 * that is a normal answer here.
 */
export function parseResolveNames(xml: string, max = 8): ResolveResult {
    const head = ewsHead(xml);
    const people: PersonSuggestion[] = [];
    const seen = new Set<string>();
    let box: Mailbox | undefined;
    let field: 'name' | 'email' | 'routing' | undefined;
    const FIELDS = { Name: 'name', EmailAddress: 'email', RoutingType: 'routing' } as const;

    for (const tok of xmlTokens(xml)) {
        if (tok.t === 'open') {
            if (tok.name === 'Mailbox') box = {};
            else if (box && Object.hasOwn(FIELDS, tok.name))
                field = FIELDS[tok.name as keyof typeof FIELDS];
            else field = undefined;
        } else if (tok.t === 'text') {
            if (box && field && box[field] === undefined) box[field] = tok.text;
        } else if (tok.name === 'Mailbox' && box) {
            const person = mailboxSuggestion(box, seen);
            if (person) {
                seen.add(emailKey(person.email));
                people.push(person);
                if (people.length >= max) break;
            }
            box = undefined;
            field = undefined;
        } else if (box) field = undefined;
    }
    return { people: people.slice(0, max), code: head.code };
}

/** Response codes of a ResolveNames answer that only mean "nothing (more) to suggest". */
export const RESOLVE_QUIET_CODES: readonly string[] = [
    'NoError',
    'ErrorNameResolutionNoResults',
    'ErrorNameResolutionMultipleResults',
];

interface Mailbox {
    name?: string;
    email?: string;
    routing?: string;
}
function mailboxSuggestion(box: Mailbox, seen: ReadonlySet<string>): PersonSuggestion | undefined {
    const email = box.email?.trim();
    const routing = box.routing?.trim().toUpperCase();
    if (!email || !isEmail(email) || (routing && routing !== 'SMTP') || seen.has(emailKey(email)))
        return;
    return { name: oneLine(box.name ?? '', MAX_NAME) || email, email };
}
