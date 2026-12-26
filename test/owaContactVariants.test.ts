import { expect, it } from 'vitest';

import { parsePersonProfile, parseResolveNamesContactJson } from '../src/main/owa/person-profile';

const email = 'guest@example.org';
const manager = 'manager@example.org';
const Mailbox = { EmailAddress: email };
it('selects the matching XML resolution and ignores an address without a key', () => {
    // Arrange
    const xml = `<Root><Resolution><Mailbox/></Resolution><Resolution><Mailbox><EmailAddress>${
        email
    }</EmailAddress></Mailbox><Contact><PhysicalAddresses><Entry><City>Home</City></Entry></PhysicalAddresses><ManagerMailbox><Mailbox><EmailAddress>${
        manager
    }</EmailAddress></Mailbox></ManagerMailbox></Contact></Resolution></Root>`;

    // Act
    const profile = parsePersonProfile(xml, email);

    // Assert
    expect(profile).toMatchObject({
        email,
        name: email,
        manager: { name: manager, email: manager },
    });
    expect(profile?.city).toBeUndefined();
});

it.each(['Resolution', 'Resolutions'])(
    'accepts JSON %s and extracts the business address',
    (key) => {
        // Arrange
        const Contact = {
            DisplayName: 'Alex',
            Department: 'Sales',
            JobTitle: 'Engineer',
            OfficeLocation: 'Room 7',
            CompanyName: 'Demo',
            ManagerMailbox: { Mailbox: { EmailAddress: manager, Name: 'Lead' } },
            PhysicalAddresses: [
                { Key: 'Home', City: 'Home' },
                { Key: 'Business', City: 'Tver' },
            ],
            DirectReports: { Mailbox: [{}, {}] },
        };
        const list = [
            null,
            { Mailbox },
            { Mailbox: { EmailAddress: 'invalid' }, Contact },
            { Mailbox, Contact },
        ];

        // Act
        const profile = parseResolveNamesContactJson({ ResolutionSet: { [key]: list } }, email);

        // Assert
        expect(profile).toMatchObject({
            email,
            name: 'Alex',
            department: 'Sales',
            title: 'Engineer',
            office: 'Room 7',
            company: 'Demo',
            manager: { email: manager, name: 'Lead' },
            directReportsCount: 2,
            city: 'Tver',
        });
    },
);

it('uses a minimal direct contact and ignores other mailbox entries', () => {
    // Arrange
    const Contact = {
        PhysicalAddresses: {},
        DirectReports: {},
        ManagerMailbox: { EmailAddress: 42 },
    };
    const contacts = [
        { Mailbox: { EmailAddress: 'other@example.org' }, Contact },
        { Mailbox: {}, Contact },
        { Mailbox, Contact },
        { Mailbox, Contact: { DisplayName: 'Later' } },
    ];

    // Act
    const profile = parseResolveNamesContactJson(contacts, email);

    // Assert
    expect(profile).toMatchObject({ name: email, email, directReportsCount: 0 });
    expect(profile?.manager).toBeUndefined();
});

it('reports a distribution list and direct reports without a contact display name', () => {
    // Arrange
    const response = {
        Mailbox: { ...Mailbox, Name: 'Team', MailboxType: 'PublicDL' },
        Contact: { DirectReports: [{}] },
    };

    // Act
    const result = parseResolveNamesContactJson(response, email);

    // Assert
    expect(result).toMatchObject({ name: 'Team', isDistributionList: true, directReportsCount: 1 });
});

it.each([
    {},
    { ResolutionSet: {} },
    { ResolutionSet: { Resolution: [{ Mailbox: { EmailAddress: 12 }, Contact: {} }] } },
])('ignores an incomplete directory result %j', (value) => {
    // Arrange
    const target = email;

    // Act
    const profile = parseResolveNamesContactJson(value, target);

    // Assert
    expect(profile).toBeUndefined();
});
