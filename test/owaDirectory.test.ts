import { expect, it } from 'vitest';

import { OwaError } from '../src/main/owa/errors';

import { connect, reply, send } from './owaFixture';

const user = 'alex@example.org';
const guest = 'guest@example.org';
const from = new Date('2027-01-11T09:00:00Z');
const until = new Date('2027-01-11T10:00:00Z');
const config = reply(JSON.stringify({ UserEmailAddress: user }));
const row = (state: string) =>
    `<FreeBusyResponse><ResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode></ResponseMessage><FreeBusyView><MergedFreeBusy>${
        state
    }</MergedFreeBusy></FreeBusyView></FreeBusyResponse>`;
const schedule = (...states: string[]) =>
    reply(`<FreeBusyResponseArray>${states.map(row).join('')}</FreeBusyResponseArray>`);
it('deduplicates the signed-in mailbox while retaining requested order', async () => {
    // Arrange
    const { client, requests } = connect([reply(), config, schedule('00', '22')]);

    // Act
    const data = await client.getAvailability([guest, user.toUpperCase()], from, until);
    const cached = await client.ownAddress();

    // Assert
    expect(data.self?.email).toBe(user);
    expect(data.people.map((p) => p.email)).toEqual([guest, user]);
    expect(cached).toBe(user);
    expect(requests()).toHaveLength(3);
    expect(requests()[2].body?.split(user)).toHaveLength(2);
});

it.each([reply('{}'), reply('', 404)])(
    'caches an unknown own address and skips empty free/busy requests %#',
    async (response) => {
        // Arrange
        const { client } = connect([reply(), response]);

        // Act
        const data = await client.getAvailability([], from, until);
        const address = await client.ownAddress();

        // Assert
        expect(address).toBeUndefined();
        expect(data.people).toEqual([]);
        expect(send).toHaveBeenCalledTimes(2);
    },
);

it.each([
    reply('', 500),
    reply('<ResponseCode>ErrorAccessDenied</ResponseCode>', 500),
    reply('<ResponseCode>ErrorAccessDenied</ResponseCode>'),
    reply('<empty/>'),
    new OwaError('network', 'offline'),
])('rejects unusable free/busy data %#', async (failure) => {
    // Arrange
    const { client } = connect([reply(), config, failure]);

    // Act
    const result = await client.getAvailability([guest], from, until).catch((e: unknown) => e);

    // Assert
    expect(result).toBeInstanceOf(OwaError);
    if (failure instanceof Error) expect(result).toBe(failure);
    else if (failure.text()) expect(result).toMatchObject({ kind: 'server' });
});

it.each([reply(''), reply('', 404), new OwaError('network', 'offline')])(
    'distinguishes missing directory data from network failure %#',
    async (response) => {
        // Arrange
        const { client } = connect([reply(), response]);

        // Act
        const data = await client.organizationHierarchy(user).catch((e: unknown) => e);

        // Assert
        if (response instanceof Error) expect(data).toBe(response);
        else expect(data).toBeUndefined();
    },
);

it.each([reply('{}'), reply('', 404)])(
    'falls back to SOAP and selects the matching directory entry %#',
    async (response) => {
        // Arrange
        const xml = `<Resolution><Mailbox><EmailAddress>${
            guest
        }</EmailAddress></Mailbox></Resolution><Resolution><Mailbox><EmailAddress>${
            user
        }</EmailAddress></Mailbox><Contact><DisplayName>Alex</DisplayName><JobTitle>QA</JobTitle><OfficeLocation>12</OfficeLocation><Department>Platform</Department><CompanyName>Example</CompanyName></Contact></Resolution>`;
        const { client, requests } = connect([reply(), response, reply(xml)]);

        // Act
        const profile = await client.personProfile(user);

        // Assert
        expect(profile).toMatchObject({
            name: 'Alex',
            email: user,
            title: 'QA',
            department: 'Platform',
            office: '12',
            company: 'Example',
        });
        expect(requests()[2].url).toContain('/EWS/');
    },
);

it('does not silently hide a connection error during own address discovery', async () => {
    // Arrange
    const error = new OwaError('network', 'offline');
    const { client } = connect([reply(), error]);

    // Act
    const result = await client.ownAddress().catch((e: unknown) => e);

    // Assert
    expect(result).toBe(error);
});

it.each([false, true])(
    'rechecks permission before sending mailbox addresses after authentication (retry %s)',
    async (retry) => {
        const { client, requests } = connect([
            reply(),
            config,
            ...(retry ? [reply('', 440), reply()] : []),
            schedule('00', '22'),
        ]);
        const sent = () => requests().filter((req) => req.body?.includes(guest));
        await expect(
            client.getAvailability([guest], from, until, () => {
                if (!retry || sent().length) throw new Error('hidden');
            }),
        ).rejects.toThrow('hidden');
        expect(sent()).toHaveLength(retry ? 1 : 0);
    },
);
