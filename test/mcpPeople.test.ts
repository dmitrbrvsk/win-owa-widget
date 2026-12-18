import { describe, expect, it } from 'vitest';

import {
    type OrgHierarchy,
    orgHierarchyPayload,
    parseOrgHierarchy,
    parsePersonProfile,
    parseResolveNamesContactJson,
} from '../src/main/owa/people';

const orgJson = {
    Manager: {
        DisplayName: 'Boss One',
        EmailAddress: { EmailAddress: 'boss@example.test' },
        TitlesArray: [{ Value: 'Director' }],
    },
    ManagementChain: [{ DisplayName: 'Top', EmailAddress: 'top@example.test' }],
    Peers: null,
    DirectReports: [{ DisplayName: 'Report', EmailAddress: 'report@example.test', Title: 'Dev' }],
};

describe('address book people requests', () => {
    it('builds the org hierarchy request for an email', () => {
        expect(orgHierarchyPayload('alice@example.test')).toEqual({
            getOrganizationHierarchyForPersonaRequest: {
                __type: 'GetOrganizationHierarchyForPersonaRequest:#Exchange',
                EmailAddress: {
                    __type: 'EmailAddress:#Exchange',
                    EmailAddress: 'alice@example.test',
                },
            },
        });
    });

    it('parses top-level and Body-wrapped org hierarchy answers', () => {
        const direct = parseOrgHierarchy(orgJson) as OrgHierarchy;
        expect(direct.inDirectory).toBe(true);
        expect(direct.manager).toEqual({
            name: 'Boss One',
            email: 'boss@example.test',
            title: 'Director',
        });
        expect(direct.peers).toEqual([]);
        expect(direct.directReports).toEqual([
            { name: 'Report', email: 'report@example.test', title: 'Dev' },
        ]);
        expect(parseOrgHierarchy({ Body: orgJson })?.manager?.email).toBe('boss@example.test');
        expect(parseOrgHierarchy({})).toBeUndefined();
        expect(parseOrgHierarchy({ Manager: null, Peers: [] })).toBeUndefined();
    });

    it('parses an EWS ResolveNames contact answer', () => {
        const xml = `<?xml version="1.0"?>
<soap:Envelope xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types"><soap:Body>
<t:ResolveNamesResponseMessage ResponseClass="Success">
<t:ResolutionSet>
<t:Resolution>
  <t:Mailbox><t:Name>Alice Doe</t:Name><t:EmailAddress>alice@example.test</t:EmailAddress><t:MailboxType>Mailbox</t:MailboxType></t:Mailbox>
  <t:Contact>
    <t:DisplayName>Alice Doe</t:DisplayName>
    <t:JobTitle>Engineer</t:JobTitle>
    <t:Department>IT</t:Department>
    <t:OfficeLocation>Moscow</t:OfficeLocation>
    <t:CompanyName>Example</t:CompanyName>
    <t:PhysicalAddresses><t:Entry Key="Business"><t:City>Moscow</t:City></t:Entry></t:PhysicalAddresses>
    <t:ManagerMailbox><t:Mailbox><t:Name>Boss</t:Name><t:EmailAddress>boss@example.test</t:EmailAddress></t:Mailbox></t:ManagerMailbox>
    <t:DirectReports><t:Mailbox><t:EmailAddress>r1@example.test</t:EmailAddress></t:Mailbox><t:Mailbox><t:EmailAddress>r2@example.test</t:EmailAddress></t:Mailbox></t:DirectReports>
  </t:Contact>
</t:Resolution>
</t:ResolutionSet>
</t:ResolveNamesResponseMessage></soap:Body></soap:Envelope>`;
        expect(parsePersonProfile(xml, 'alice@example.test')).toMatchObject({
            name: 'Alice Doe',
            email: 'alice@example.test',
            title: 'Engineer',
            department: 'IT',
            office: 'Moscow',
            city: 'Moscow',
            company: 'Example',
            manager: { name: 'Boss', email: 'boss@example.test' },
            directReportsCount: 2,
            inDirectory: true,
        });
        expect(parsePersonProfile(xml, 'nobody@example.test')).toBeUndefined();
    });

    it('parses an OWA JSON ResolveNames contact answer', () => {
        const json = {
            Body: {
                ResponseMessages: [
                    {
                        ResolutionSet: {
                            Resolutions: [
                                {
                                    Mailbox: {
                                        EmailAddress: 'alice@example.test',
                                        Name: 'Alice Doe',
                                        MailboxType: 'Mailbox',
                                    },
                                    Contact: {
                                        DisplayName: 'Alice Doe',
                                        JobTitle: 'Engineer',
                                        Department: 'IT',
                                        OfficeLocation: 'Moscow',
                                        ManagerMailbox: {
                                            Mailbox: {
                                                Name: 'Boss',
                                                EmailAddress: 'boss@example.test',
                                            },
                                        },
                                        DirectReports: [
                                            { Mailbox: { EmailAddress: 'r1@example.test' } },
                                        ],
                                    },
                                },
                            ],
                        },
                    },
                ],
            },
        };
        expect(parseResolveNamesContactJson(json, 'alice@example.test')).toMatchObject({
            name: 'Alice Doe',
            email: 'alice@example.test',
            title: 'Engineer',
            manager: { name: 'Boss', email: 'boss@example.test' },
            directReportsCount: 1,
        });
        expect(parseResolveNamesContactJson(json, 'other@example.test')).toBeUndefined();
    });
});
